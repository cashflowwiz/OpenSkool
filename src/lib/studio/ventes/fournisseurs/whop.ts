// Les ventes du studio par Whop.
//
// - Ce qui se paie aujourd'hui (prix, bumps, frais de départ, remise déduite) part en un seul paiement, sur une page du
//   site (/paiement/whop) qui affiche le formulaire de carte de Whop : c'est ainsi que Whop garde une carte en
//   encaissant. Rien n'est dû aujourd'hui mais il faut une carte (essai gratuit) : la même page l'enregistre seulement.
// - Upsell en un clic : un paiement avec la carte gardée, l'acheteur présent. Si sa banque veut le voir, la page
//   reprend ce même paiement et lui montre l'étape de sa banque.
// - Abonnements et paiements en plusieurs fois : le studio tient lui-même le calendrier (../abonnements.ts) et débite la
//   carte gardée à chaque échéance. Deux offres de rythmes différents tiennent dans une même commande.
// - Whop répond avant que la banque ait décidé : chaque paiement se relit jusqu'à son résultat.
// - Le prix est envoyé taxe comprise : l'acheteur paie le montant affiché.
import 'server-only';
import { randomBytes } from 'node:crypto';
import { siteUrl } from '../../../config';
import { one, q } from '../../../db';
import { cleWhop, essaiPermis } from '../reglages';
import { FERME } from './essai';
import { estObj, idDe, txt, type Obj } from './stripe-api';
import { ErreurVente, type DemandeDebit, type FournisseurVentes, type LigneAPayer, type SessionLue } from './types';
import { argentWhop, chercherWhop, compteWhop, direRefusWhop, ecrireWhop, ErreurWhop, estRefus, lireWhop } from './whop-api';

const JOUR = 86400e3;
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const enHttps = () => siteUrl().startsWith('https://');
const REFUS = 'The payment didn’t go through. You haven’t been charged. Try again, or use another card.';

// Le bac à sable accepte la carte 4242 de n'importe qui : hors développement, il est réservé à l'administrateur.
async function verifier(): Promise<void> {
  const mode = await cleWhop();
  if (!mode || (mode === 'test' && !(await essaiPermis()))) throw new ErreurVente(FERME);
}
async function compte(): Promise<string> {
  const c = await compteWhop();
  if (!c) throw new Error('Whop key missing.');
  return c.id;
}

// Un prix Whop fait sur mesure : Whop réutilise celui qui a déjà exactement ces attributs.
const prixWhop = (titre: string, cents: number, devise: string): Obj => ({
  billing_type: 'one_time', currency: devise.toLowerCase(), initial_price: cents / 100, title: titre.slice(0, 80), visibility: 'hidden', override_tax_type: 'inclusive',
});

// ── L'état d'un paiement ────────────────────────────────────────────────────────────────────────────────────

type Etat = { etat: 'paye' } | { etat: 'action'; secret: string } | { etat: 'refuse'; message: string } | { etat: 'en_cours' };
const estSetup = (ref: string) => ref.startsWith('sint_');
const objetDe = (ref: string) => `/${estSetup(ref) ? 'setup_intents' : 'payments'}/${encodeURIComponent(ref)}`;

async function etatDe(ref: string): Promise<Etat> {
  const s = await lireWhop(`${objetDe(ref)}/status`);
  const statut = txt(s.status);
  const e = estObj(s.last_payment_error) ? s.last_payment_error : estObj(s.last_setup_error) ? s.last_setup_error : null;
  const refus = () => ({ etat: 'refuse' as const, message: direRefusWhop(e ? txt(e.decline_code) ?? txt(e.code) : null) });
  if (statut === 'succeeded') return { etat: 'paye' };
  if (statut === 'canceled') return refus();
  // Pas encore essayé, ou refusé et prêt à resservir : seul le motif fait la différence.
  if (statut === 'requires_confirmation') return e ? refus() : { etat: 'en_cours' };
  if (statut === 'requires_action') {
    const secret = txt(s.client_secret) ?? txt((await lireWhop(objetDe(ref))).client_secret);
    return secret ? { etat: 'action', secret } : { etat: 'en_cours' };
  }
  return { etat: 'en_cours' };
}

// Relit un paiement jusqu'à son résultat, ou jusqu'à la fin du délai.
async function attendre(ref: string, delai: number): Promise<Etat> {
  const fin = Date.now() + delai;
  for (let ms = 400; ; ms = Math.min(ms + 300, 1500)) {
    const e = await etatDe(ref);
    if (e.etat !== 'en_cours' || Date.now() + ms > fin) return e;
    await pause(ms);
  }
}

// Un paiement refusé ou abandonné ne doit plus pouvoir aboutir plus tard : on l'annule, et on dit où il en est vraiment.
async function annuler(ref: string): Promise<Etat> {
  if (estSetup(ref)) { const e = await etatDe(ref); return e.etat === 'paye' ? e : { etat: 'refuse', message: REFUS }; }
  try {
    await ecrireWhop(`${objetDe(ref)}/void`, {}, `annuler:${ref}`);
    return { etat: 'refuse', message: REFUS };
  } catch (e) {
    if (!(e instanceof ErreurWhop) || e.statut >= 500) throw e;
    return etatDe(ref);
  }
}

// La carte gardée et le compte du client, une fois payé.
async function carteDe(ref: string): Promise<{ client: string | null; moyen: string | null; objet: Obj }> {
  const o = await lireWhop(objetDe(ref));
  const client = txt(o.member_id), moyen = txt(o.payment_method_id);
  return { client: client && moyen ? client : null, moyen: client ? moyen : null, objet: o };
}

// Whop compte parfois dans la devise du compte du vendeur : on compare dans celle de la vente quand elle y est. Un
// total plus haut vient d'une taxe ajoutée par Whop, qui n'est pas à nous ; un total plus bas est une erreur.
function verifierMontant(o: Obj, du: number, devise: string): void {
  const lu = [o.total, o.presentment_total].map(argentWhop).find((m) => m && m.devise === devise);
  if (lu && lu.cents < du - 1) throw new Error(`Whop payment ${txt(o.id)}: ${lu.cents} received, ${du} expected.`);
}

// ── Les pages de paiement ───────────────────────────────────────────────────────────────────────────────────

export interface PageWhop {
  id: string; sale_id: string; sale_item_id: string | null; subscription_id: string | null; amount_cents: number; currency: string; lines: LigneAPayer[];
  mention: string; metadata: Obj; save_card: boolean; back_url: string; expire: boolean; ferme: boolean; occupe: boolean; attempt: number; token: string | null; payment_ref: string | null;
  email: string; nom: string; titre: string; pays: string | null; zip: string | null;
}
const PAGE = `select p.id, p.sale_id, p.sale_item_id, p.subscription_id, p.amount_cents, p.currency, p.lines, p.mention, p.metadata, p.save_card, p.back_url,
    p.expires_at <= now() as expire, p.closed_at is not null as ferme, coalesce(p.busy_until > now(), false) as occupe, p.attempt, p.token, p.payment_ref, k.email,
    trim(coalesce(c.buyer->>'first_name', k.first_name, '') || ' ' || coalesce(c.buyer->>'last_name', k.last_name, '')) as nom, coalesce(p.lines->0->>'titre', '') as titre,
    s.shipping->>'country' as pays, s.shipping->>'zip' as zip
  from whop_pages p join sales s on s.id = p.sale_id join contacts k on k.id = s.contact_id left join checkouts c on c.sale_id = s.id`;
export const estPageWhop = (v: unknown): v is string => typeof v === 'string' && /^wp_[A-Za-z0-9_-]{32}$/.test(v);
export const lirePageWhop = async (id: unknown): Promise<PageWhop | null> => (estPageWhop(id) ? one<PageWhop>(`${PAGE} where p.id = $1`, [id]) : null);

const DUREE_MIN = 35;
async function ouvrirPage(d: { cle: string; venteId: string; ligneId?: string; abonnementId?: string; lignes: LigneAPayer[]; total: number; devise: string; mention: string; garder: boolean; retour: string; expire?: Date; commence?: string; metadata?: Obj }): Promise<{ url: string; session: string }> {
  await q(`insert into whop_pages (id, cle, sale_id, sale_item_id, subscription_id, amount_cents, currency, lines, mention, save_card, back_url, expires_at, payment_ref, metadata)
           values ($1,$2,$3,$4,$5,$6,$7,$8::text::jsonb,$9,$10,$11,$12,$13,$14::text::jsonb) on conflict (cle) do nothing`,
    [`wp_${randomBytes(24).toString('base64url')}`, d.cle, d.venteId, d.ligneId ?? null, d.abonnementId ?? null, d.total, d.devise, JSON.stringify(d.lignes), d.mention, d.garder, d.retour,
      (d.expire ?? new Date(Date.now() + DUREE_MIN * 60_000)).toISOString(), d.commence ?? null, JSON.stringify(d.metadata ?? {})]);
  const { id } = (await one<{ id: string }>(`select id from whop_pages where cle = $1`, [d.cle]))!;
  return { url: `/paiement/whop?s=${id}`, session: id };
}

// Envoie à Whop l'essai noté sur la page. La même demande, avec la même clé, quand sa réponse s'est perdue.
async function lancer(p: PageWhop): Promise<string> {
  const retour = `${siteUrl()}/paiement/retour?session_id=${p.id}`;
  const commun: Obj = {
    account_id: await compte(), confirmation_token: p.token, email: p.email, ...(enHttps() ? { return_url: retour } : {}),
    metadata: { ...p.metadata, sale: p.sale_id, page: p.id, attempt: String(p.attempt), ...(p.sale_item_id ? { line: p.sale_item_id } : {}), ...(p.subscription_id ? { subscription: p.subscription_id } : {}) },
  };
  const titre = p.lines.length > 1 ? `${p.titre.slice(0, 60)} + ${p.lines.length - 1} more` : p.titre;
  try {
    const o = p.amount_cents > 0 ? await ecrireWhop('/payments', { ...commun, variant: prixWhop(titre, p.amount_cents, p.currency) }, `${p.id}:${p.attempt}`)
      : await ecrireWhop('/setup_intents', { ...commun, currency: p.currency.toLowerCase() }, `${p.id}:${p.attempt}`);
    const ref = txt(o.id);
    if (!ref) throw new Error('Whop returned no payment.');
    await q(`update whop_pages set payment_ref = $2, token = null where id = $1`, [p.id, ref]);
    return ref;
  } catch (e) {
    if (estRefus(e)) await q(`update whop_pages set token = null where id = $1`, [p.id]);
    throw e;
  }
}

// Le paiement en cours de la page, retrouvé si sa réponse s'est perdue ; null s'il n'y en a pas.
async function paiementDe(p: PageWhop): Promise<string | null> {
  if (p.payment_ref || !p.token) return p.payment_ref;
  try { return await lancer(p); } catch (e) { if (estRefus(e)) return null; throw e; }
}

/** L'acheteur a rempli le formulaire de Whop : encaisse (ou enregistre la carte) avec le jeton qu'il a rendu. */
export async function payerPageWhop(id: string, jeton: string): Promise<Etat | { etat: 'fermee' }> {
  await verifier();
  const pris = await one(`update whop_pages set busy_until = now() + interval '4 minutes' where id = $1 and closed_at is null and expires_at > now() and (busy_until is null or busy_until < now()) returning id`, [id]);
  if (!pris) { const p = await lirePageWhop(id); return p?.occupe ? { etat: 'en_cours' } : { etat: 'fermee' }; }
  try {
    // Un essai d'avant (refusé, ou laissé à l'étape de la banque) se ferme avant le suivant : jamais deux à la fois.
    const avant = await paiementDe((await lirePageWhop(id))!);
    if (avant) {
      let e = await etatDe(avant);
      if (e.etat === 'action' || e.etat === 'refuse') e = await annuler(avant);
      if (e.etat !== 'refuse') return e;
    }
    await q(`update whop_pages set attempt = attempt + 1, token = $2, payment_ref = null where id = $1`, [id, jeton]);
    const ref = await lancer((await lirePageWhop(id))!);
    const e = await attendre(ref, 12_000);
    if (e.etat !== 'refuse') return e;
    const a = await annuler(ref);
    return a.etat === 'refuse' ? e : a;
  } catch (e) {
    if (!estRefus(e)) throw e;
    console.error('[ventes whop]', e.message);
    return { etat: 'refuse', message: e.code === 'price_too_low' ? direRefusWhop(e.code) : REFUS };
  } finally {
    await q(`update whop_pages set busy_until = null where id = $1`, [id]);
  }
}

/** Ce que la page montre : le formulaire, ou le paiement commencé (`secret`) que l'acheteur peut encore confirmer avec sa
    banque ; null quand il n'y a plus rien à payer ici. */
export async function etatPageWhop(p: PageWhop): Promise<{ secret: string | null } | null> {
  if (p.ferme || p.expire || p.occupe) return null;
  const ref = await paiementDe(p);
  if (!ref) return { secret: null };
  const e = await etatDe(ref);
  return e.etat === 'action' ? { secret: e.secret } : e.etat === 'refuse' ? { secret: null } : null;
}

async function lirePage(id: string, fermee = false): Promise<SessionLue> {
  const vide = { montant_cents: 0, devise: null, reference: null, client: null, moyen: null };
  const p = await lirePageWhop(id);
  if (!p) return { etat: 'expiree', ...vide };
  if (p.occupe && !p.payment_ref) return { etat: 'en_cours', ...vide };
  const ref = await paiementDe(p);
  const e: Etat = ref ? await etatDe(ref) : { etat: 'refuse', message: '' };
  if (ref && e.etat === 'paye') {
    const { client, moyen, objet } = await carteDe(ref);
    if (estSetup(ref)) return { etat: 'enregistree', ...vide, client, moyen };
    verifierMontant(objet, p.amount_cents, p.currency);
    return { etat: 'payee', montant_cents: p.amount_cents, devise: p.currency, reference: ref, client, moyen };
  }
  if (e.etat === 'en_cours' || p.occupe) return { etat: 'en_cours', ...vide };
  if (p.ferme) return { etat: 'expiree', ...vide };
  // Le temps est passé : un paiement resté à l'étape de la banque est annulé, sauf s'il vient d'aboutir.
  if (p.expire) {
    if (await fermerPage(id)) return { etat: 'expiree', ...vide };
    return fermee ? { etat: 'en_cours', ...vide } : lirePage(id, true);
  }
  return { etat: 'ouverte', ...vide };
}

async function fermerPage(id: string): Promise<boolean> {
  const pris = await one(`update whop_pages set closed_at = now() where id = $1 and closed_at is null and (busy_until is null or busy_until < now()) returning id`, [id]);
  if (!pris) return false;
  try {
    const ref = await paiementDe((await lirePageWhop(id))!);
    if (!ref) return true;
    const e = await etatDe(ref), a = e.etat === 'action' || e.etat === 'refuse' ? await annuler(ref) : e;
    if (a.etat === 'refuse') return true;
  } catch (e) { await q(`update whop_pages set closed_at = null where id = $1`, [id]); throw e; }
  await q(`update whop_pages set closed_at = null where id = $1`, [id]);
  return false;
}

// Le paiement annoncé par Whop pour une page dont la réponse s'était perdue.
export async function rattacherPaiement(pageId: string, essai: string, ref: string): Promise<void> {
  await q(`update whop_pages set payment_ref = $3, token = null where id = $1 and attempt::text = $2 and payment_ref is null`, [pageId, essai, ref]);
}

// ── L'interface ─────────────────────────────────────────────────────────────────────────────────────────────

// Débite la carte gardée. `present` : l'acheteur est là et peut répondre à sa banque.
async function debiterCarte(d: { client: string; moyen: string; titre: string; montant_cents: number; devise: string; present: boolean; metadata: Obj; idempotence: string }): Promise<string> {
  const present = d.present && enHttps();
  const o = await ecrireWhop('/payments', {
    account_id: await compte(), member_id: d.client, payment_method_id: d.moyen, off_session: !present,
    ...(present ? { return_url: `${siteUrl()}/paiement/retour` } : {}), variant: prixWhop(d.titre, d.montant_cents, d.devise), metadata: d.metadata,
  }, d.idempotence);
  const ref = txt(o.id);
  if (!ref) throw new Error('Whop returned no payment.');
  return ref;
}

const meta = (o: Obj): Obj => (estObj(o.metadata) ? o.metadata : {});

export const whop: FournisseurVentes = {
  id: 'whop',

  async payer(d) {
    await verifier();
    const r = await ouvrirPage({
      cle: `caisse:${d.caisseId}:${d.tentative}`, venteId: d.venteId, lignes: d.lignes, total: d.total_cents, devise: d.devise, mention: d.mention,
      garder: d.garderCarte, retour: d.retour, expire: d.expire,
    });
    return { etat: 'rediriger', ...r };
  },

  async debiter(d) {
    await verifier();
    if (!d.client || !d.moyen) return { etat: 'carte' };
    if (d.montant_cents === 0) return { etat: 'paye', reference: '' };
    let ref: string;
    try {
      ref = await debiterCarte({ client: d.client, moyen: d.moyen, titre: d.titre, montant_cents: d.montant_cents, devise: d.devise, present: true, metadata: { sale: d.venteId, line: d.ligneId }, idempotence: `offre:${d.ligneId}:${d.tentative}` });
    } catch (e) {
      // Carte retirée, client supprimé, clé changée : la carte gardée ne sert plus, il faut en redemander une.
      if (estRefus(e)) { console.error('[ventes whop]', e.message); return { etat: 'carte' }; }
      throw e;
    }
    const e = await attendre(ref, 25_000);
    if (e.etat === 'paye') return { etat: 'paye', reference: ref };
    if (e.etat === 'action') return { etat: 'carte', reference: ref };
    if (e.etat === 'en_cours') throw new Error(`Whop payment ${ref} is still being decided.`);
    const a = await annuler(ref);
    return a.etat === 'paye' ? { etat: 'paye', reference: ref } : { etat: 'refuse', message: e.message };
  },

  async pageDeSecours(d: DemandeDebit, commence) {
    await verifier();
    return ouvrirPage({
      cle: `secours:${d.ligneId}:${d.tentative}`, venteId: d.venteId, ligneId: d.ligneId, lignes: [{ titre: d.titre, montant_cents: d.montant_cents }], total: d.montant_cents,
      devise: d.devise, mention: d.mention, garder: true, retour: d.retour, expire: d.expire, commence,
    });
  },

  pages: { lire: (id) => lirePage(id), fermer: fermerPage },

  async debitDeLaLigne(client, ligneId) {
    const o = await chercherWhop('/payments', { member_id: client, created_after: new Date(Date.now() - 2 * JOUR).toISOString() }, (p) => meta(p).line === ligneId && txt(p.status) !== 'void');
    const ref = o && txt(o.id);
    if (!ref) return null;
    const e = await etatDe(ref), a = e.etat === 'action' || e.etat === 'refuse' ? await annuler(ref) : e;
    if (a.etat === 'refuse') return null;
    if (a.etat !== 'paye') throw new Error(`Whop payment ${ref} is still being decided.`);
    const du = (await one<{ du: number }>(`select amount_cents - discount_cents as du from sale_items where id = $1`, [ligneId]))!.du;
    return { reference: ref, montant_cents: Number(du) };
  },

  async prelever(d) {
    const echeance = d.echeance.toISOString(), numero = String(d.numero);
    const metadata = { sale: d.venteId, subscription: d.abonnementId, due: echeance, number: numero };
    // Une page ouverte pour payer ce retard ne sert plus : un seul paiement à la fois.
    if (await one(`select 1 from whop_pages where subscription_id = $1 and amount_cents > 0 and busy_until > now()`, [d.abonnementId])) return { etat: 'en_cours' };
    await q(`update whop_pages set closed_at = now() where subscription_id = $1 and amount_cents > 0 and closed_at is null`, [d.abonnementId]);
    let ref: string | null = null;
    if (d.partie) {
      const o = await chercherWhop('/payments', { created_after: new Date(d.partie.getTime() - 600e3).toISOString() },
        (p) => { const m = meta(p); return m.subscription === d.abonnementId && m.due === echeance && m.number === numero; });
      ref = o && txt(o.id);
    }
    if (!ref && d.relire) return { etat: 'refuse', message: 'The subscription was canceled.' };
    if (!ref && (!d.client || !d.moyen)) return { etat: 'refuse', message: 'No card is saved. Add a card to continue.' };
    try {
      ref ??= await debiterCarte({
        client: d.client!, moyen: d.moyen!, titre: d.titre, montant_cents: d.montant_cents, devise: d.devise, present: d.present,
        metadata, idempotence: `echeance:${d.abonnementId}:${numero}`,
      });
    } catch (e) {
      // Une clé retirée ou sans droit n'est pas la faute du client : on réessaiera sans rien lui compter.
      if (!estRefus(e) || e.statut === 401 || e.statut === 403) throw e;
      console.error('[ventes whop]', e.message);
      return { etat: 'refuse', message: 'The saved card can’t be charged anymore. Update your card to continue.' };
    }
    const e = await attendre(ref, 25_000);
    if (e.etat === 'paye') return { etat: 'paye', reference: ref };
    if (e.etat === 'en_cours') return { etat: 'en_cours' };
    if (e.etat === 'action' && d.present && !d.relire) {
      const page = await ouvrirPage({
        cle: `echeance:${d.abonnementId}:${numero}:${randomBytes(9).toString('base64url')}`, venteId: d.venteId, abonnementId: d.abonnementId,
        lignes: [{ titre: d.titre, montant_cents: d.montant_cents }], total: d.montant_cents, devise: d.devise, mention: '', garder: true, retour: '/', commence: ref, metadata,
      });
      return { etat: 'confirmer', url: page.url };
    }
    const a = await annuler(ref);
    if (a.etat === 'paye') return { etat: 'paye', reference: ref };
    return { etat: 'refuse', message: e.etat === 'action' ? 'Your bank asks you to confirm this payment.' : e.message };
  },

  async rembourser(d) {
    const c = await one<{ amount_cents: number; refunded_cents: number }>(`select amount_cents, refunded_cents from charges where provider_ref = $1`, [d.reference]);
    const total = argentWhop((await lireWhop(objetDe(d.reference))).total);
    if (!c || !total) throw new ErreurVente('Whop couldn’t refund this payment. Check it in your Whop dashboard.');
    // Tout ce qui reste part sans montant ; une partie, au prorata dans la devise où Whop tient ce paiement.
    const tout = c.refunded_cents + d.montant_cents >= c.amount_cents;
    try {
      await ecrireWhop(`${objetDe(d.reference)}/refund`, {
        ...(tout ? {} : { partial_amount: Math.round((total.cents * d.montant_cents) / c.amount_cents) / 100 }), metadata: { refund: d.remboursementId },
      }, `remboursement:${d.remboursementId}`);
    } catch (e) {
      if (estRefus(e)) throw new ErreurVente(`Whop refused this refund${e.statut === 403 ? ': the API key is missing a permission (payment:manage)' : ''}. Check the payment in your Whop dashboard.`);
      throw e;
    }
    const fait = await chercherWhop('/refunds', { payment_id: d.reference }, (r) => meta(r).refund === d.remboursementId);
    if (fait && ['failed', 'canceled'].includes(txt(fait.status) ?? '')) throw new ErreurVente('Whop couldn’t refund this payment. Check it in your Whop dashboard.');
    return { reference: (fait && txt(fait.id)) ?? `whop_${d.remboursementId}` };
  },

  async ouvrirAbonnement() { return null; },
  async resilier() { /* le studio tient seul ces abonnements : il cesse simplement de débiter la carte */ },

  async pageCarte(d) {
    await verifier();
    const r = await ouvrirPage({ cle: `carte:${d.abonnementId}:${randomBytes(9).toString('base64url')}`, venteId: d.venteId, abonnementId: d.abonnementId, lignes: [{ titre: d.titre, montant_cents: 0 }], total: 0, devise: d.devise, mention: '', garder: true, retour: '/' });
    const t = new URLSearchParams(d.retour.split('?')[1] ?? '').get('t');
    return `${r.url}${t ? `&t=${encodeURIComponent(t)}` : ''}`;
  },

  remboursements: remboursementsDe,

  async litige(id) {
    const d = await lireWhop(`/disputes/${encodeURIComponent(id)}`);
    const p = estObj(d.payment) ? d.payment : {};
    const debit = idDe(d.payment), statut = txt(d.status) ?? '';
    const c = debit ? await one<{ amount_cents: number }>(`select amount_cents from charges where provider_ref = $1`, [debit]) : null;
    const conteste = argentWhop(d.amount), paye = argentWhop(p.amount);
    const meme = txt(d.currency) === txt(p.currency);
    const part = conteste && paye && paye.cents > 0 && meme ? Math.min(1, conteste.cents / paye.cents) : 1;
    return {
      debit, reference: txt(d.id) ?? id, montant_cents: Math.round((c?.amount_cents ?? 0) * part),
      etat: statut.startsWith('warning_') ? 'question' : statut === 'won' ? 'won' : statut === 'lost' || statut === 'prevented' ? 'lost' : 'open',
    };
  },
};

// Les remboursements d'un paiement, ramenés à la devise de la vente.
async function remboursementsDe(debit: string) {
  const c = await one<{ amount_cents: number }>(`select amount_cents from charges where provider_ref = $1`, [debit]);
  if (!c) return [];
  const faits: Obj[] = [];
  await chercherWhop('/refunds', { payment_id: debit }, (r) => { if (['succeeded', 'pending', 'requires_action'].includes(txt(r.status) ?? '')) faits.push(r); return false; });
  if (faits.length === 0) return [];
  const p = await lireWhop(objetDe(debit));
  const total = argentWhop(p.total)?.cents ?? 0, rendu = argentWhop(p.refunded_amount)?.cents ?? 0;
  const lus = faits.reverse().map((r) => ({
    reference: txt(r.id) ?? '', notre: txt(meta(r).refund),
    montant_cents: total > 0 ? Math.round(((argentWhop(r.amount)?.cents ?? 0) * c.amount_cents) / total) : 0,
  })).filter((r) => r.reference);
  // Tout est rendu : les arrondis d'une conversion ne doivent pas laisser un centime.
  if (total > 0 && rendu >= total && lus.length) lus[lus.length - 1].montant_cents = c.amount_cents - lus.slice(0, -1).reduce((s, r) => s + r.montant_cents, 0);
  return lus;
}
