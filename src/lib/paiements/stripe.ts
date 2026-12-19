// Les paiements par Stripe (stripe.com). Stripe envoie ses événements à /api/paiements/stripe, signés : l'en-tête
// Stripe-Signature porte « t=<horodatage>,v1=<signature> », HMAC-SHA256 en hexadécimal de « t.corps brut » avec le
// secret du webhook (whsec_…). Il est vérifié avant toute lecture, en temps constant, à cinq minutes près.
//
// L'événement ne sert qu'à savoir QUOI relire : l'état est toujours relu chez Stripe avec la clé d'API (une clé
// restreinte en lecture suffit, plus l'écriture « Customer portal » pour le bouton « Gérer l'abonnement »). Même avec
// un secret volé, personne ne peut donc inventer un paiement. Les relectures fixent la version d'API (STRIPE_VERSION) :
// les noms des champs ne changent pas sous nos pieds quand Stripe publie une nouvelle version.
//
// - Abonnement (sub_…) : une commande st_sub_…, accès tant que l'abonnement est active, trialing ou past_due.
// - Achat unique par Checkout (pi_…) : une commande st_pi_…, accès tant que le paiement n'est pas remboursé en entier.
// - La formation est reconnue par l'identifiant du produit Stripe (prod_…) ou du prix (price_…) noté dans sa fiche.
// - Montants hors taxes : total moins la taxe calculée par Stripe (Stripe Tax), quand il y en a une.
import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { q, one } from '../db';
import { lireReglage } from '../reglages';
import { siteUrl } from '../config';
import { appliquerCommande, accueillir, reserverEvenement, libererEvenement, noterEvenement, noterDernier, type CommandeNormalisee, type Intervalle, type PaiementNormalise, type StatutAbonnement } from './commandes';

type Obj = Record<string, unknown>;
const estObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const nb = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const id = (v: unknown) => txt(v) ?? (estObj(v) ? txt(v.id) : null);
const centimes = (v: unknown) => { const n = nb(v); return n === null ? null : Math.round(n) / 100; };
const unix = (v: unknown) => { const n = nb(v); return n === null ? null : new Date(n * 1000).toISOString(); };

const API = 'https://api.stripe.com/v1';
export const STRIPE_VERSION = '2024-06-20';
const TOLERANCE_S = 5 * 60;

export const EVENEMENTS_STRIPE = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'invoice.paid', 'invoice.payment_failed', 'charge.refunded',
];
// Ceux que seules les ventes du studio traitent (src/lib/studio/ventes/webhook.ts) : à cocher aussi chez Stripe.
export const EVENEMENTS_VENTES = ['checkout.session.expired', 'charge.dispute.created', 'charge.dispute.closed'];

export function signerStripe(secret: string, ts: string, corps: string): string {
  return createHmac('sha256', secret).update(`${ts}.${corps}`, 'utf8').digest('hex');
}

export function verifierStripe(corps: string, entete: string | null, secret: string, maintenant = Date.now()): string | null {
  if (!entete) return 'missing Stripe-Signature header';
  const parts = entete.split(',').map((x) => x.trim().split('='));
  const ts = parts.find(([k]) => k === 't')?.[1];
  const recues = parts.filter(([k, v]) => k === 'v1' && v && /^[0-9a-f]{64}$/i.test(v)).map(([, v]) => Buffer.from(v, 'hex'));
  if (!ts || !/^\d+$/.test(ts) || !recues.length) return 'malformed signature';
  if (Math.abs(maintenant / 1000 - Number(ts)) > TOLERANCE_S) return 'timestamp outside the five-minute window';
  const attendue = Buffer.from(signerStripe(secret, ts, corps), 'hex');
  return recues.some((r) => r.length === attendue.length && timingSafeEqual(r, attendue)) ? null : 'invalid signature';
}

async function cle(): Promise<string> {
  const c = await lireReglage('STRIPE_SECRET_KEY');
  if (!c) throw new Error('Stripe key missing: nothing can be fetched.');
  return c;
}

export async function stripeApi(chemin: string, options: { methode?: 'GET' | 'POST'; corps?: Record<string, string>; cleImposee?: string } = {}): Promise<Obj> {
  const r = await fetch(`${API}${chemin}`, {
    method: options.methode ?? 'GET',
    headers: {
      Authorization: `Bearer ${options.cleImposee ?? (await cle())}`,
      'Stripe-Version': STRIPE_VERSION,
      ...(options.corps ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: options.corps ? new URLSearchParams(options.corps).toString() : undefined,
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => null)) as unknown;
  if (!r.ok || !estObj(j)) throw new Error(`Stripe ${r.status} on ${chemin.split('?')[0]}`);
  return j;
}

// Vérifie une clé collée dans l'admin. null si Stripe la refuse.
export async function compteDeLaCle(c: string): Promise<{ nom: string; test: boolean } | null> {
  try {
    const b = await stripeApi('/balance', { cleImposee: c });
    return { nom: 'Stripe', test: b.livemode === false };
  } catch (e) {
    if (/Stripe 40[13]/.test((e as Error).message)) return null;
    throw e;
  }
}

// Les identifiants reliés à l'espace, pour choisir entre produit et prix sur une ligne d'achat.
async function refsReliees(): Promise<Set<string>> {
  return new Set((await q<{ id: string }>(`select payment_ref as id from products where payment_ref is not null
                                           union select product_uuid from acces_global`)).map((r) => r.id));
}

function intervalle(rec: Obj): Intervalle {
  const unite = txt(rec.interval);
  const n = nb(rec.interval_count) ?? 1;
  if (unite === 'year') return 'year';
  if (unite === 'month') return n >= 6 ? 'semester' : n >= 3 ? 'trimester' : 'month';
  if (unite === 'week') return n >= 2 ? 'biweekly' : 'month';
  return 'month';
}

const nomEnDeux = (nom: string | null) => { const [p, ...r] = (nom ?? '').split(' '); return { prenom: p || null, nom: r.join(' ') || null }; };

// --- Abonnement ---------------------------------------------------------------------------------

export async function commandeAbonnement(subId: string): Promise<{ commande: CommandeNormalisee; refs: string[] }> {
  const s = await stripeApi(`/subscriptions/${encodeURIComponent(subId)}?expand[]=customer&expand[]=items.data.price&expand[]=latest_invoice`);
  const client = estObj(s.customer) ? s.customer : {};
  const ligne = estObj(s.items) && Array.isArray(s.items.data) ? s.items.data.filter(estObj)[0] ?? {} : {};
  const prix = estObj(ligne.price) ? ligne.price : {};
  const produit = id(prix.product);
  const prixId = txt(prix.id);
  const relies = await refsReliees();
  const ref = [produit, prixId].find((x) => x && relies.has(x)) ?? produit ?? prixId;

  const statut = txt(s.status);
  // La fin de la période payée : sur l'abonnement, ou sur sa ligne (versions récentes de l'API Stripe).
  const finPeriode = unix(s.current_period_end) ?? unix(ligne.current_period_end);
  const finPrevue = unix(s.cancel_at) ?? finPeriode;
  let acces = statut === 'active' || statut === 'trialing' || statut === 'past_due';
  let abo: StatutAbonnement = statut === 'past_due' || statut === 'unpaid' ? 'past_due'
    : acces ? (s.cancel_at_period_end === true || nb(s.cancel_at) !== null ? 'canceling' : 'active') : 'expired';

  // Les factures payées de l'abonnement, avec leur charge pour les remboursements.
  const factures = await stripeApi(`/invoices?subscription=${encodeURIComponent(subId)}&limit=100&expand[]=data.charge`);
  const paiements: PaiementNormalise[] = [];
  for (const f of Array.isArray(factures.data) ? factures.data.filter(estObj) : []) {
    if (txt(f.status) !== 'paid' || !txt(f.id)) continue;
    const ttc = centimes(f.amount_paid);
    const taxe = centimes(f.tax) ?? 0;
    const ht = ttc === null ? null : Math.round((ttc - taxe) * 100) / 100;
    const charge = estObj(f.charge) ? f.charge : {};
    const rembourse = centimes(charge.amount_refunded) ?? 0;
    const transitions = estObj(f.status_transitions) ? f.status_transitions : {};
    paiements.push({
      uuid: txt(f.id)!, status: charge.refunded === true ? 'refunded' : 'succeeded',
      paid_at: unix(transitions.paid_at) ?? unix(f.created), amount_excl_tax: ht, amount_incl_tax: ttc,
      refunded_amount_excl_tax: ttc && ht !== null && rembourse ? Math.round(rembourse * ht / ttc * 100) / 100 : 0,
      currency: txt(f.currency), receipt_url: txt(f.hosted_invoice_url),
    });
  }
  paiements.sort((a, b) => String(a.paid_at).localeCompare(String(b.paid_at)));
  // Un abonnement arrêté avant terme garde l'accès jusqu'à la fin de la période payée ; seul le remboursement complet
  // du dernier paiement le ferme tout de suite. Un abonnement impayé (unpaid, incomplete_expired) n'est pas gardé, ni
  // celui que Stripe arrête après des cartes refusées : sa période en cours n'a jamais été payée.
  const derniereFacture = estObj(s.latest_invoice) ? txt(s.latest_invoice.status) : null;
  const motif = estObj(s.cancellation_details) ? txt(s.cancellation_details.reason) : null;
  const impaye = motif === 'payment_failed' || derniereFacture === 'open' || derniereFacture === 'uncollectible';
  const rembourseTout = paiements.at(-1)?.status === 'refunded';
  const garde = statut === 'canceled' && !rembourseTout && !impaye && Boolean(finPeriode && new Date(finPeriode) > new Date());
  if (garde) { acces = true; abo = 'canceling'; }
  if (rembourseTout) { acces = false; abo = 'expired'; }
  const dernier = paiements.filter((p) => p.amount_excl_tax !== null && p.amount_excl_tax > 0).at(-1);
  const quantite = nb(ligne.quantity) ?? 1;
  const montant = dernier?.amount_excl_tax ?? (centimes(prix.unit_amount) !== null ? centimes(prix.unit_amount)! * quantite : null);
  const debut = unix(s.start_date) ?? unix(s.created);

  return {
    refs: [produit, prixId].filter(Boolean) as string[],
    commande: {
      uuid: `st_${subId}`,
      provider: 'stripe',
      email: txt(client.email),
      ...nomEnDeux(txt(client.name)),
      mode: 'subscription',
      interval: intervalle(estObj(prix.recurring) ? prix.recurring : {}),
      subscription_status: abo,
      current_period_ends_at: finPeriode,
      // En cours d'annulation : l'accès court jusqu'au dernier jour payé ; qui se renouvelle n'a pas de fin d'accès.
      acces_jusqu_au: acces && abo === 'canceling' ? finPrevue ?? null : null,
      amount_excl_tax: montant,
      currency: txt(s.currency) ?? txt(prix.currency),
      // Un essai sans paiement ouvre l'accès (la date de début compte), mais n'entre pas dans le MRR.
      first_paid_at: paiements[0]?.paid_at ?? (statut === 'trialing' ? debut : null),
      access_revoked_at: acces ? null : unix(s.ended_at) ?? new Date().toISOString(),
      customer_ref: txt(client.id),
      items: [{ id: 1, product_uuid: ref ?? null, offer_uuid: prixId, title: txt(prix.nickname), is_fulfillable: acces }],
      payments: paiements,
      created_at: debut,
      updated_at: new Date().toISOString(),
    },
  };
}

// --- Achat unique par Checkout --------------------------------------------------------------------

export async function commandeAchat(session: Obj): Promise<{ commande: CommandeNormalisee; refs: string[] } | null> {
  const pi = id(session.payment_intent);
  if (!pi) return null;
  const intention = await stripeApi(`/payment_intents/${encodeURIComponent(pi)}?expand[]=latest_charge`);
  const charge = estObj(intention.latest_charge) ? intention.latest_charge : {};
  const lignes = estObj(session.line_items) && Array.isArray(session.line_items.data) ? session.line_items.data.filter(estObj) : [];
  const relies = await refsReliees();
  const refs: string[] = [];
  const items = lignes.map((l, i) => {
    const prix = estObj(l.price) ? l.price : {};
    const produit = id(prix.product);
    const prixId = txt(prix.id);
    refs.push(...([produit, prixId].filter(Boolean) as string[]));
    return { id: i + 1, product_uuid: [produit, prixId].find((x) => x && relies.has(x)) ?? produit ?? prixId, offer_uuid: prixId, title: txt(l.description), is_fulfillable: false };
  });
  const paye = txt(intention.status) === 'succeeded';
  const ttc = centimes(intention.amount_received) ?? centimes(session.amount_total);
  const totaux = estObj(session.total_details) ? session.total_details : {};
  const taxe = centimes(totaux.amount_tax) ?? 0;
  const ht = ttc === null ? null : Math.round((ttc - taxe) * 100) / 100;
  const rembourse = centimes(charge.amount_refunded) ?? 0;
  const toutRembourse = charge.refunded === true || (ttc !== null && rembourse >= ttc - 0.01 && rembourse > 0);
  const acces = paye && !toutRembourse;
  const details = estObj(session.customer_details) ? session.customer_details : {};
  const payeLe = unix(charge.created) ?? unix(intention.created);
  return {
    refs,
    commande: {
      uuid: `st_${pi}`,
      provider: 'stripe',
      email: txt(details.email) ?? txt(session.customer_email),
      ...nomEnDeux(txt(details.name)),
      mode: 'one_off',
      amount_excl_tax: ht,
      currency: txt(intention.currency),
      first_paid_at: paye ? payeLe : null,
      access_revoked_at: acces ? null : new Date().toISOString(),
      customer_order_url: txt(charge.receipt_url),
      customer_ref: id(session.customer),
      items: items.map((i) => ({ ...i, is_fulfillable: acces })),
      payments: paye ? [{
        uuid: pi, status: toutRembourse ? 'refunded' : 'succeeded', paid_at: payeLe, amount_excl_tax: ht, amount_incl_tax: ttc,
        refunded_amount_excl_tax: ttc && ht !== null && rembourse ? Math.round(rembourse * ht / ttc * 100) / 100 : 0,
        currency: txt(intention.currency), receipt_url: txt(charge.receipt_url),
      }] : [],
      created_at: unix(session.created),
      updated_at: new Date().toISOString(),
    },
  };
}

async function sessionDe(sessionId: string): Promise<Obj> {
  return stripeApi(`/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=line_items.data.price`);
}

async function sessionDuPaiement(pi: string): Promise<Obj | null> {
  const l = await stripeApi(`/checkout/sessions?payment_intent=${encodeURIComponent(pi)}&limit=1&expand[]=data.line_items.data.price`);
  return Array.isArray(l.data) ? l.data.filter(estObj)[0] ?? null : null;
}

// --- Réception -----------------------------------------------------------------------------------

export async function recevoirStripe(req: Request): Promise<{ statut: number; corps: Obj }> {
  const secret = await lireReglage('STRIPE_WEBHOOK_SECRET');
  if (!secret || !(await lireReglage('STRIPE_SECRET_KEY'))) return { statut: 503, corps: { erreur: 'Stripe is not configured: nothing is accepted' } };
  const brut = await req.text();
  if (brut.length > 500_000) return { statut: 413, corps: { erreur: 'payload too large' } };
  const refus = verifierStripe(brut, req.headers.get('stripe-signature'), secret);
  if (refus) return { statut: 401, corps: { erreur: refus } };

  let j: unknown;
  try { j = JSON.parse(brut); } catch { return { statut: 400, corps: { erreur: 'unreadable body' } }; }
  if (!estObj(j) || !estObj(j.data) || !estObj(j.data.object)) return { statut: 400, corps: { erreur: 'unreadable body' } };
  const type = txt(j.type);
  const idEv = txt(j.id);
  if (!type || !idEv) return { statut: 400, corps: { erreur: 'missing type or ID' } };
  if (!EVENEMENTS_STRIPE.includes(type)) return { statut: 200, corps: { recu: true, ignore: type } };
  const objet = j.data.object;

  const idTrace = createHash('sha256').update(`stripe:${idEv}`).digest('hex');
  if (!(await reserverEvenement(idTrace, `stripe:${type}`, null))) return { statut: 200, corps: { recu: true, doublon: true } };
  try {
    return await traiterStripe(idTrace, type, objet);
  } catch (e) {
    await libererEvenement(idTrace);
    throw e;
  }
}

async function traiterStripe(idTrace: string, type: string, objet: Obj): Promise<{ statut: number; corps: Record<string, unknown> }> {
  // Ce qu'il faut relire : un abonnement, ou un paiement unique passé par Checkout.
  let sub: string | null = null;
  let session: Obj | null = null;
  if (type.startsWith('customer.subscription.')) sub = txt(objet.id);
  else if (type.startsWith('checkout.session.')) {
    session = await sessionDe(txt(objet.id) ?? '');
    if (txt(session.mode) === 'subscription') { sub = id(session.subscription); session = null; }
  } else if (type.startsWith('invoice.')) {
    sub = id((await stripeApi(`/invoices/${encodeURIComponent(txt(objet.id) ?? '')}`)).subscription);
  } else if (type === 'charge.refunded') {
    const c = await stripeApi(`/charges/${encodeURIComponent(txt(objet.id) ?? '')}?expand[]=invoice`);
    sub = estObj(c.invoice) ? id(c.invoice.subscription) : null;
    if (!sub && id(c.payment_intent)) session = await sessionDuPaiement(id(c.payment_intent)!);
  }

  const lu = sub ? await commandeAbonnement(sub) : session ? await commandeAchat(session) : null;
  if (!lu) {
    await noterEvenement(idTrace, `stripe:${type}`, null, false);
    return { statut: 200, corps: { recu: true, ignore: 'neither a subscription nor a Checkout purchase' } };
  }
  const relies = await refsReliees();
  await noterDernier('stripe', lu.refs[0] ?? null, lu.refs.some((r) => relies.has(r)));
  const a = await appliquerCommande(lu.commande, true);
  await accueillir(a, lu.commande.items.some((i) => i.is_fulfillable));
  await noterEvenement(idTrace, `stripe:${type}`, lu.commande.uuid, a.gardee);
  return { statut: 200, corps: { recu: true, gardee: a.gardee, raison: a.raison ?? null } };
}

// Le portail client de Stripe (changer de carte, résilier, factures) : une adresse à usage unique, créée au clic.
export async function lienPortail(orderUuid: string, userId: string): Promise<string | null> {
  const o = await one<{ customer_ref: string | null }>(
    `select customer_ref from orders where uuid = $1 and user_id = $2 and provider = 'stripe'`, [orderUuid, userId]);
  if (!o?.customer_ref) return null;
  const s = await stripeApi('/billing_portal/sessions', { methode: 'POST', corps: { customer: o.customer_ref, return_url: `${siteUrl()}/compte?onglet=achats` } });
  const url = txt(s.url);
  return url && url.startsWith('https://billing.stripe.com/') ? url : null;
}
