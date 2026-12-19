// Les paiements par Whop (whop.com). Whop envoie ses événements à /api/paiements/whop, signés selon Standard Webhooks
// v1 : HMAC-SHA256 de « webhook-id.webhook-timestamp.corps brut » avec le secret du webhook tel quel (ws_…, préfixe
// compris), en base64 dans l'en-tête webhook-signature. Le secret est collé par l'admin (onglet Paiements) et gardé
// chiffré (src/lib/reglages.ts).
//
// Une adhésion Whop (mem_…) devient une commande de l'espace (wh_mem_…). L'accès s'ouvre à membership.activated ou
// payment.succeeded, se ferme à la fin de la période payée (même désactivée avant terme), ou tout de suite à un remboursement total. La formation est reconnue
// par l'identifiant du produit Whop (prod_…) ou de son prix (plan_…) noté dans sa fiche.
//
// Lecture de l'API v1 de Whop : billing_period_days, current_period_end,
// renewal_price, most_recent_action (« renewing_on »), variant_id (le prix) et tax.amount. Sans ces noms, un abonnement
// se lit comme un achat unique sans aucune erreur visible. Le revenu se compte hors taxes (total moins tax.amount).
import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { q, one } from '../db';
import { lireReglage } from '../reglages';
import { deviseParDefaut } from '../config';
import { appliquerCommande, accueillir, reserverEvenement, libererEvenement, noterEvenement, noterDernier, type CommandeNormalisee, type PaiementNormalise, type StatutAbonnement, type Intervalle } from './commandes';

type Obj = Record<string, unknown>;
const estObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const TOLERANCE_S = 5 * 60;

export const EVENEMENTS_WHOP = ['membership.activated', 'membership.updated', 'membership.deactivated', 'membership.cancel_at_period_end_changed', 'payment.succeeded', 'refund.created', 'refund.updated'];
// Ce que les ventes du studio ajoutent (src/lib/studio/ventes/webhook.ts).
export const EVENEMENTS_WHOP_VENTES = ['setup_intent.succeeded', 'dispute.created', 'dispute.updated'];
const ACTIVATION = new Set(['membership.activated', 'membership.went_valid']);
const DESACTIVATION = new Set(['membership.deactivated', 'membership.went_invalid']);
const STATUTS_VALIDES = new Set(['active', 'trialing', 'past_due', 'completed']);

function cles(secret: string): Buffer[] {
  const c = [Buffer.from(secret, 'utf8')];
  if (secret.startsWith('whsec_')) c.push(Buffer.from(secret.slice(6), 'base64'));
  return c;
}

export function signerWhop(secret: string, id: string, ts: string, corps: string, cle = cles(secret)[0]): string {
  return createHmac('sha256', cle).update(`${id}.${ts}.${corps}`).digest('base64');
}

export function verifierWhop(corps: string, h: Headers, secret: string, maintenant = Date.now()): string | null {
  const id = h.get('webhook-id');
  const ts = h.get('webhook-timestamp');
  const sig = h.get('webhook-signature');
  if (!id || !ts || !sig) return 'missing signature headers';
  const n = Number(ts);
  if (!Number.isFinite(n) || Math.abs(maintenant / 1000 - n) > TOLERANCE_S) return 'timestamp outside the five-minute window';
  const recues = sig.split(' ').map((s) => s.trim()).filter((s) => s.startsWith('v1,')).map((s) => Buffer.from(s.slice(3), 'base64'));
  for (const cle of cles(secret)) {
    const attendue = Buffer.from(signerWhop(secret, id, ts, corps, cle), 'base64');
    if (recues.some((r) => r.length === attendue.length && timingSafeEqual(r, attendue))) return null;
  }
  return 'invalid signature';
}

// Un montant Whop : nombre, nombre écrit en texte, ou objet { amount, currency }.
function argent(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  if (estObj(v)) return argent(v.amount);
  return null;
}
function dateIso(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v > 1e12 ? v : v * 1000).toISOString();
  const t = txt(v);
  if (!t) return null;
  const d = new Date(/^\d+$/.test(t) ? Number(t) * 1000 : t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Ce que Whop envoie vraiment (mesuré dans son environnement de test le 17/12/2026) :
// - membership.activated arrive avant payment.succeeded et sans e-mail : l'adhésion attend ici son paiement, sinon sa
//   durée et sa date de fin se perdent (un abonné annuel serait compté mensuel) ;
// - un message par remboursement, avec le seul montant de celui-ci : deux remboursements partiels s'additionnent ;
// - l'adhésion reste « active » chez Whop après un remboursement complet.
const attente = (uuid: string) => `whop_attente:${uuid}`;

async function mettreEnAttente(uuid: string, type: string, idEv: string, d: Obj, quand: string): Promise<void> {
  const garder = ['id', 'status', 'product', 'product_id', 'plan', 'variant_id', 'billing_period_days', 'current_period_start', 'current_period_end',
    'renewal_period_end', 'renewal_price', 'most_recent_action', 'cancel_at_period_end', 'manage_url'];
  const data = Object.fromEntries(garder.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  await q(`insert into meta (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur
           where (meta.valeur::jsonb->>'quand') <= (excluded.valeur::jsonb->>'quand')`, [attente(uuid), JSON.stringify({ type, idEv, quand, data })]);
}
async function reprendreAttente(uuid: string): Promise<void> {
  const r = await one<{ valeur: string }>(`delete from meta where cle = $1 returning valeur`, [attente(uuid)]);
  if (!r) return;
  const a = JSON.parse(r.valeur) as { type: string; idEv: string; quand: string; data: Obj };
  await traiterWhop(a.type, a.idEv, a.data, a.quand, true);
}

// La somme remboursée d'un paiement, remboursement par remboursement (un renvoi du même ne compte qu'une fois).
async function cumulRembourse(paiement: string, d: Obj | null): Promise<number> {
  const cle = `whop_rembourse:${paiement}`;
  if (d) {
    const statut = txt(d.status)?.toLowerCase();
    const montant = statut === 'failed' || statut === 'canceled' ? 0 : argent(d.amount) ?? 0;
    await q(`insert into meta (cle, valeur) values ($1, $2)
             on conflict (cle) do update set valeur = (meta.valeur::jsonb || excluded.valeur::jsonb)::text`, [cle, JSON.stringify({ [txt(d.id) ?? 'unique']: montant })]);
  }
  const r = await one<{ valeur: string }>(`select valeur from meta where cle = $1`, [cle]);
  return r ? Object.values(JSON.parse(r.valeur) as Record<string, number>).reduce((t, x) => t + x, 0) : 0;
}

export async function recevoirWhop(req: Request): Promise<{ statut: number; corps: Obj }> {
  const secret = await lireReglage('WHOP_WEBHOOK_SECRET');
  if (!secret) return { statut: 503, corps: { erreur: 'Whop secret missing: nothing is accepted' } };
  const brut = await req.text();
  if (brut.length > 300_000) return { statut: 413, corps: { erreur: 'payload too large' } };
  const refus = verifierWhop(brut, req.headers, secret);
  if (refus) return { statut: 401, corps: { erreur: refus } };

  let j: unknown;
  try { j = JSON.parse(brut); } catch { return { statut: 400, corps: { erreur: 'unreadable body' } }; }
  if (!estObj(j)) return { statut: 400, corps: { erreur: 'unreadable body' } };
  const type = txt(j.type) ?? txt(j.action);
  const idEv = req.headers.get('webhook-id') ?? txt(j.id);
  const d = estObj(j.data) ? j.data : {};
  if (!type || !idEv) return { statut: 400, corps: { erreur: 'missing type or ID' } };
  return traiterWhop(type, idEv, d, dateIso(j.timestamp) ?? new Date().toISOString());
}

async function traiterWhop(type: string, idEv: string, d: Obj, quand: string, differe = false): Promise<{ statut: number; corps: Obj }> {
  const estPaiement = type === 'payment.succeeded';
  const estRemboursement = type === 'refund.created' || type === 'refund.updated';
  // Un changement de résiliation (fin de période demandée ou annulée) change le statut, pas l'accès.
  const estAdhesion = ACTIVATION.has(type) || DESACTIVATION.has(type) || type === 'membership.updated' || type === 'membership.cancel_at_period_end_changed';
  if (!estPaiement && !estRemboursement && !estAdhesion) return { statut: 200, corps: { recu: true, ignore: type } };

  // Les liens de l'événement : adhésion, produit, prix, acheteur, paiement.
  const p = estRemboursement ? (estObj(d.payment) ? d.payment : {}) : estPaiement ? d : {};
  const m = estAdhesion ? d : estObj(p.membership) ? p.membership : estObj(d.membership) ? d.membership : {};
  const src = estAdhesion ? d : p;
  const produitObj = estObj(src.product) ? src.product : {};
  const planObj = estObj(src.plan) ? src.plan : {};
  const user = estObj(src.user) ? src.user : estObj(d.user) ? d.user : {};
  const adhesion = estAdhesion ? txt(d.id) : txt(m.id) ?? txt(src.membership_id);
  const paiementId = estPaiement ? txt(d.id) : estRemboursement ? txt(p.id) ?? txt(d.payment_id) : null;
  const produitId = txt(produitObj.id) ?? txt(src.product_id);
  // API v1 de Whop : le prix s'appelle variant_id.
  const planId = txt(planObj.id) ?? txt(src.plan_id) ?? txt(src.variant_id);
  const email = txt(user.email) ?? txt(src.email) ?? txt(src.customer_email);

  // La commande de l'espace : une par adhésion (à défaut, par paiement), reprise de la base pour garder ce qui est su.
  const cle = adhesion ?? paiementId;
  if (!cle || !/^[A-Za-z0-9_-]{3,70}$/.test(cle)) return { statut: 200, corps: { recu: true, ignore: 'neither a membership nor a payment' } };
  const uuid = `wh_${cle}`;
  const avant = await one<{ email: string; recu: string | null; remote_updated_at: Date | null; first_paid_at: Date | null; amount_excl_tax: string | null; currency: string | null; produit: string | null; titre: string | null; acces: boolean | null; mode: string | null; interval: string | null; abo: string | null; fin: Date | null; expire: Date | null; paye: Date | null; dernier: string | null }>(
    `select o.email, o.customer_order_url as recu, o.remote_updated_at, o.first_paid_at, o.amount_excl_tax, o.currency,
            o.mode, o.interval, o.subscription_status as abo, o.current_period_ends_at as fin, o.expires_at as expire,
            (select max(paid_at) from payments where order_uuid = o.uuid and status = 'succeeded') as paye,
            (select status from payments where order_uuid = o.uuid order by paid_at desc nulls last limit 1) as dernier,
            (select product_uuid from order_items where order_uuid = o.uuid limit 1) as produit,
            (select title from order_items where order_uuid = o.uuid limit 1) as titre,
            (select is_fulfillable from order_items where order_uuid = o.uuid limit 1) as acces
       from orders o where o.uuid = $1`, [uuid]);

  const relies = new Set((await q<{ id: string }>(`select payment_ref as id from products where payment_ref is not null
                                                    union select product_uuid from acces_global`)).map((r) => r.id));
  const produit = [produitId, planId].find((x) => x && relies.has(x)) ?? avant?.produit ?? produitId ?? planId;
  const relie = Boolean(produit && relies.has(produit));
  await noterDernier('whop', produitId ?? planId, relie);

  if (estAdhesion && !email && !avant) {
    if (relie) {
      await mettreEnAttente(uuid, type, idEv, d, quand);
      // Le paiement a pu passer entre-temps : l'adhésion s'applique alors tout de suite.
      if (await one(`select uuid from orders where uuid = $1`, [uuid])) await reprendreAttente(uuid);
    }
    return { statut: 200, corps: { recu: true, gardee: false, raison: 'waiting for the payment', relie } };
  }

  // L'accès : ouvert, fermé, ou inchangé (null).
  let acces: boolean | null = null;
  if (ACTIVATION.has(type) || estPaiement) acces = true;
  else if (DESACTIVATION.has(type)) acces = false;
  else if (type === 'membership.updated') { const s = txt(d.status); acces = s ? STATUTS_VALIDES.has(s) : null; }
  // Un paiement remboursé en entier, en une ou plusieurs fois, ferme l'accès si c'est le dernier paiement de l'abonné.
  const payeA = dateIso(p.paid_at) ?? dateIso(p.created_at);
  const cumul = paiementId ? await cumulRembourse(paiementId, estRemboursement && relie ? d : null) : 0;
  const totalPaye = argent(p.total) ?? argent(p.subtotal) ?? (avant?.amount_excl_tax ? Number(avant.amount_excl_tax) : null);
  const rendu = cumul > 0 && totalPaye !== null && cumul >= totalPaye - 0.01;
  const payeDepuis = Boolean(avant?.paye && payeA && new Date(avant.paye) > new Date(payeA));
  if (rendu) acces = payeDepuis ? null : false;
  // Whop laisse l'adhésion « active » après un remboursement complet : seul un nouveau paiement rouvre l'accès.
  const dejaRendu = estAdhesion && avant?.dernier === 'refunded';
  if (dejaRendu) acces = false;
  // Un paiement plus ancien que la fermeture connue (renvoi tardif de Whop après un remboursement ou une
  // résiliation) ne rouvre pas l'accès : seul un paiement fait après la fermeture le rouvre.
  const payeLeBrut = estPaiement ? dateIso(d.paid_at) ?? dateIso(d.created_at) : null;
  if (estPaiement && !rendu && avant && avant.acces === false && avant.remote_updated_at && (!payeLeBrut || new Date(payeLeBrut) <= new Date(avant.remote_updated_at))) acces = false;
  // Une résiliation ou une désactivation ne ferme l'accès qu'à la fin de la période payée ; seul un remboursement
  // complet le ferme tout de suite. La date de fin vient de Whop, sinon de ce que la base sait.
  const rembourseTout = (rendu && acces === false) || dejaRendu;
  // Une période commencée après le dernier paiement n'a pas été payée (cartes refusées) : elle ne se garde pas.
  const debut = dateIso(m.current_period_start);
  const impaye = estAdhesion && (avant?.abo === 'past_due' || Boolean(debut && avant?.paye && new Date(avant.paye).getTime() < new Date(debut).getTime() - 86_400_000));
  const finPayee = dateIso(m.renewal_period_end) ?? dateIso(m.current_period_end) ?? (avant?.expire ? new Date(avant.expire).toISOString() : null) ?? (avant?.fin ? new Date(avant.fin).toISOString() : null);
  const garde = acces === false && !rembourseTout && !impaye && avant?.acces !== false && Boolean(finPayee && new Date(finPayee) > new Date());
  if (garde) acces = true;
  const ouvert = acces ?? avant?.acces ?? false;

  // Les montants : le total payé, et le hors taxes (total moins la taxe quand Whop la donne).
  const devise = (txt(p.currency) ?? (estObj(p.total) ? txt(p.total.currency) : null) ?? avant?.currency ?? deviseParDefaut()).toUpperCase();
  const ttc = estPaiement ? argent(d.total) ?? argent(d.subtotal) : null;
  // API v1 : la taxe est dans tax.amount (TVA comprise dans le prix, collectée par Whop).
  const taxe = estPaiement ? argent(d.tax_amount) ?? (estObj(d.tax) ? argent(d.tax.amount) : null) : null;
  const ht = ttc !== null ? Math.round((ttc - (taxe ?? 0)) * 100) / 100 : avant?.amount_excl_tax ? Number(avant.amount_excl_tax) : null;
  const payeLe = estPaiement ? dateIso(d.paid_at) ?? dateIso(d.created_at) ?? quand : null;
  const paiements: PaiementNormalise[] = [];
  if (estPaiement && paiementId) {
    // Le reçu Whop du client : whop.com/billing/receipt/<pay_…>/.
    paiements.push({ uuid: paiementId, status: rendu ? 'refunded' : 'succeeded', paid_at: payeLe, amount_excl_tax: ht, amount_incl_tax: ttc,
      refunded_amount_excl_tax: ttc && ht !== null ? Math.round(cumul * ht / ttc * 100) / 100 : cumul, currency: devise,
      receipt_url: /^pay_[A-Za-z0-9]+$/.test(paiementId) ? `https://whop.com/billing/receipt/${paiementId}/` : null });
  }
  if (estRemboursement && paiementId) {
    const ex = await one<{ status: string; paid_at: Date | null; amount_excl_tax: string | null; amount_incl_tax: string | null; currency: string | null }>(
      `select status, paid_at, amount_excl_tax, amount_incl_tax, currency from payments where uuid = $1`, [paiementId]);
    if (ex) {
      const partHt = ex.amount_incl_tax && ex.amount_excl_tax ? cumul * Number(ex.amount_excl_tax) / Number(ex.amount_incl_tax) : cumul;
      paiements.push({ uuid: paiementId, status: rendu ? 'refunded' : (ex.status as PaiementNormalise['status']),
        paid_at: ex.paid_at ? new Date(ex.paid_at).toISOString() : null, amount_excl_tax: ex.amount_excl_tax === null ? null : Number(ex.amount_excl_tax),
        amount_incl_tax: ex.amount_incl_tax === null ? null : Number(ex.amount_incl_tax), refunded_amount_excl_tax: Math.round(partHt * 100) / 100, currency: ex.currency });
    }
  }

  // Abonnement ou paiement unique : lu sur le prix Whop (plan_type, billing_period en jours), sinon sur l'adhésion
  // (une date de renouvellement), sinon sur ce que la base sait déjà.
  // API v1 de Whop : billing_period_days et current_period_end sur l'adhésion ; renewal_price non nul pour un abonnement
  // (sans ces noms, les abonnés annuels étaient pris pour des achats uniques).
  const jours = argent(planObj.billing_period) ?? argent(m.billing_period_days);
  const typePlan = txt(planObj.plan_type);
  const finPeriode = dateIso(m.renewal_period_end) ?? dateIso(m.current_period_end);
  const renouvelle = (argent(m.renewal_price) ?? 0) > 0 || txt(m.most_recent_action) === 'renewing_on';
  // billing_reason du paiement Whop : subscription_create, subscription_cycle… pour un abonnement.
  const raison = txt(p.billing_reason);
  const abonnement = typePlan === 'renewal' || (jours !== null && jours > 0) || Boolean(finPeriode) || renouvelle || Boolean(raison?.startsWith('subscription'))
    || (typePlan !== 'one_time' && avant?.mode === 'subscription');
  // Sans durée connue, on garde ce que la base sait ; à défaut, un abonnement est compté mensuel.
  const intervalle: Intervalle = jours === null ? (avant?.interval as Intervalle | undefined) ?? 'month'
    : jours >= 360 ? 'year' : jours >= 175 ? 'semester' : jours >= 85 ? 'trimester' : jours >= 25 ? 'month' : 'biweekly';
  const statutM = txt(m.status);
  let abo: StatutAbonnement | null = (avant?.abo as StatutAbonnement | null) ?? null;
  if (statutM === 'active' || statutM === 'trialing') abo = m.cancel_at_period_end === true || (m.cancel_at_period_end === undefined && avant?.abo === 'canceling') ? 'canceling' : 'active';
  else if (statutM === 'past_due' || statutM === 'unresolved') abo = 'past_due';
  else if (statutM === 'canceled' || statutM === 'expired' || statutM === 'completed') abo = 'expired';
  if (garde) abo = 'canceling';
  else if (DESACTIVATION.has(type) || rembourseTout) abo = 'expired';
  else if (!abo) abo = ouvert ? 'active' : 'expired';
  if (!ouvert && (abo === 'active' || abo === 'canceling')) abo = 'expired';

  // Un paiement ou un remboursement n'apporte que des montants : il passe même s'il arrive après un état plus récent.
  const monnaie = estPaiement || estRemboursement;
  const nom = txt(user.name) ?? '';
  const [prenom, ...reste] = nom.split(' ');
  const commande: CommandeNormalisee = {
    uuid,
    provider: 'whop',
    email: email ?? avant?.email ?? null,
    prenom: prenom || null,
    nom: reste.join(' ') || null,
    first_paid_at: avant?.first_paid_at ? new Date(avant.first_paid_at).toISOString() : payeLe ?? quand,
    access_revoked_at: ouvert ? null : quand,
    mode: abonnement ? 'subscription' : 'one_off',
    interval: abonnement ? intervalle : null,
    subscription_status: abonnement ? abo : null,
    current_period_ends_at: abonnement ? finPeriode ?? (avant?.fin ? new Date(avant.fin).toISOString() : null) : null,
    // En cours d'annulation : l'accès court jusqu'au dernier jour payé ; qui se renouvelle n'a pas de fin d'accès.
    acces_jusqu_au: abonnement ? (ouvert && abo === 'canceling' && finPayee ? finPayee : null) : undefined,
    amount_excl_tax: ht,
    currency: devise,
    items: [{ id: 1, product_uuid: produit ?? null, offer_uuid: planId, title: txt(produitObj.title) ?? txt(produitObj.name) ?? avant?.titre ?? null, is_fulfillable: ouvert }],
    payments: paiements,
    customer_order_url: estPaiement && paiementId ? `https://whop.com/billing/receipt/${paiementId}/` : avant?.recu ?? null,
    // La page Whop où le client change de carte ou résilie : manage_url de l'adhésion.
    manage_url: txt(m.manage_url),
    created_at: avant ? null : quand,
    updated_at: (monnaie || differe) && avant?.remote_updated_at && new Date(avant.remote_updated_at) > new Date(quand) ? new Date(avant.remote_updated_at).toISOString() : quand,
  };

  const idTrace = createHash('sha256').update(`whop:${idEv}`).digest('hex');
  if (!(await reserverEvenement(idTrace, `whop:${type}`, uuid))) return { statut: 200, corps: { recu: true, doublon: true } };
  let a: Awaited<ReturnType<typeof appliquerCommande>>;
  try {
    a = await appliquerCommande(commande, monnaie || differe);
    await accueillir(a, ouvert);
  } catch (e) {
    await libererEvenement(idTrace);
    throw e;
  }
  await noterEvenement(idTrace, `whop:${type}`, uuid, a.gardee);
  if (estPaiement && a.gardee) await reprendreAttente(uuid);
  return { statut: 200, corps: { recu: true, gardee: a.gardee, raison: a.raison ?? null, relie } };
}
