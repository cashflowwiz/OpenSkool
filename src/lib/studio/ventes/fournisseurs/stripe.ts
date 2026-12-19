// Les ventes du studio par Stripe.
//
// - Ce qui se paie aujourd'hui (prix, bumps, frais de départ, remise déduite) passe en une fois par Checkout, la page
//   de Stripe : mode « payment », ou « setup » quand rien n'est dû mais qu'une carte est nécessaire (essai gratuit).
//   setup_future_usage=off_session garde la carte sur le client créé pour ce passage.
// - Chaque abonnement ou paiement en plusieurs fois devient ensuite un abonnement Stripe à lui, qui commence au
//   prochain paiement (billing_cycle_anchor sans prorata, ou trial_end pour un essai) : deux offres de rythmes
//   différents tiennent dans une même commande, et les montants sont exactement ceux du récapitulatif.
// - Plusieurs fois : cancel_at tombe à la fin de la dernière période payée, et l'abonnement est arrêté dès que le
//   dernier paiement est encaissé (../abonnements-stripe.ts).
// - Upsell en un clic : PaymentIntent hors session confirmé tout de suite avec la carte gardée. Si la banque demande
//   une authentification, l'intention est annulée et une page Checkout prend le relais.
// - Un client Stripe est créé à chaque passage, jamais retrouvé par l'e-mail tapé : Checkout proposerait sinon la carte
//   d'un autre à qui connaît son adresse.
import 'server-only';
import { createHash } from 'node:crypto';
import { siteUrl } from '../../../config';
import { stripeApi } from '../../../paiements/stripe';
import { lireReglage } from '../../../reglages';
import { one, q } from '../../../db';
import { ajouterIntervalle, type Intervalle } from '../calcul';
import { cleStripe, essaiPermis } from '../reglages';
import { ErreurVente, type AbonnementAOuvrir, type DemandeDebit, type FournisseurVentes, type LigneAPayer, type SessionLue } from './types';
import { ErreurStripe, dateUnix, direRefus, ecrireStripe, estObj, idDe, liste, nb, txt, unix } from './stripe-api';
import { FERME } from './essai';

const RETOUR = () => `${siteUrl()}/paiement/retour?session_id={CHECKOUT_SESSION_ID}`;
const absolu = (chemin: string) => (chemin.startsWith('/') ? `${siteUrl()}${chemin}` : chemin);

// Avec une clé de test, la carte 4242 passe pour tout le monde : hors développement, réservée à l'administrateur.
async function verifier(): Promise<void> {
  const mode = await cleStripe();
  if (!mode || (mode === 'test' && !(await essaiPermis()))) throw new ErreurVente(FERME);
}

function lignesCheckout(lignes: LigneAPayer[], devise: string): Record<string, string> {
  const corps: Record<string, string> = {};
  lignes.filter((l) => l.montant_cents > 0).forEach((l, i) => {
    corps[`line_items[${i}][price_data][currency]`] = devise.toLowerCase();
    corps[`line_items[${i}][price_data][product_data][name]`] = l.titre.slice(0, 250);
    corps[`line_items[${i}][price_data][unit_amount]`] = String(l.montant_cents);
    corps[`line_items[${i}][quantity]`] = '1';
  });
  return corps;
}

async function ouvrirCheckout(d: { venteId: string; ligneId?: string; lignes: LigneAPayer[]; devise: string; total: number; garder: boolean; mention: string; expire: Date; retour: string; email: string; client: string | null; idempotence: string }): Promise<{ url: string; session: string }> {
  const meta = { sale: d.venteId, ...(d.ligneId ? { line: d.ligneId } : {}) };
  const corps: Record<string, string> = {
    mode: d.total > 0 ? 'payment' : 'setup',
    success_url: RETOUR(),
    cancel_url: absolu(d.retour),
    'payment_method_types[0]': 'card',
    expires_at: unix(d.expire),
    client_reference_id: d.venteId,
  };
  if (d.client) corps.customer = d.client;
  else { corps.customer_email = d.email; if (d.garder || d.total === 0) corps.customer_creation = 'always'; }
  for (const [k, v] of Object.entries(meta)) corps[`metadata[${k}]`] = v;
  if (d.mention) corps['custom_text[submit][message]'] = d.mention.slice(0, 1200);
  if (d.total > 0) {
    Object.assign(corps, lignesCheckout(d.lignes, d.devise));
    if (d.garder) corps['payment_intent_data[setup_future_usage]'] = 'off_session';
    for (const [k, v] of Object.entries(meta)) corps[`payment_intent_data[metadata][${k}]`] = v;
  } else {
    for (const [k, v] of Object.entries(meta)) corps[`setup_intent_data[metadata][${k}]`] = v;
  }
  const s = await ecrireStripe('/checkout/sessions', corps, { idempotence: d.idempotence });
  const url = txt(s.url), session = txt(s.id);
  if (!url || !url.startsWith('https://') || !session) throw new Error('Stripe returned no payment page.');
  return { url, session };
}

// Un produit Stripe par offre et par compte (l'abonnement en exige un) : créé une fois, puis réutilisé.
async function produitStripe(offerId: string | null, titre: string): Promise<string> {
  const compte = createHash('sha256').update((await lireReglage('STRIPE_SECRET_KEY')) ?? '').digest('hex').slice(0, 12);
  const cle = `produit:${compte}:${offerId ?? createHash('sha256').update(titre).digest('hex').slice(0, 16)}`;
  const connu = await one<{ ref: string }>(`select ref from stripe_refs where cle = $1`, [cle]);
  if (connu) return connu.ref;
  const p = await ecrireStripe('/products', { name: titre.slice(0, 250) });
  const ref = txt(p.id);
  if (!ref) throw new Error('Stripe returned no product.');
  await q(`insert into stripe_refs (cle, ref) values ($1, $2) on conflict (cle) do nothing`, [cle, ref]);
  return (await one<{ ref: string }>(`select ref from stripe_refs where cle = $1`, [cle]))!.ref;
}

async function lireSession(id: string): Promise<SessionLue> {
  const s = await stripeApi(`/checkout/sessions/${encodeURIComponent(id)}?expand[]=payment_intent&expand[]=setup_intent`);
  const pi = estObj(s.payment_intent) ? s.payment_intent : {};
  const si = estObj(s.setup_intent) ? s.setup_intent : {};
  const statut = txt(s.status);
  const etat: SessionLue['etat'] = statut === 'open' ? 'ouverte' : statut === 'expired' ? 'expiree'
    : txt(s.mode) === 'setup' ? (txt(si.status) === 'succeeded' ? 'enregistree' : 'en_cours')
      : txt(s.payment_status) === 'paid' && txt(pi.status) === 'succeeded' ? 'payee' : 'en_cours';
  return {
    etat,
    montant_cents: nb(pi.amount_received) ?? 0,
    devise: txt(pi.currency)?.toUpperCase() ?? null,
    reference: txt(pi.id),
    client: idDe(s.customer),
    moyen: idDe(pi.payment_method) ?? idDe(si.payment_method),
  };
}

// Le débit réussi d'une offre en un clic, retrouvé chez Stripe quand sa réponse s'est perdue.
async function debitDeLaLigne(client: string, ligneId: string): Promise<{ reference: string; montant_cents: number } | null> {
  const r = await stripeApi(`/payment_intents?customer=${encodeURIComponent(client)}&limit=100`);
  const pi = liste(r).find((p) => txt(p.status) === 'succeeded' && estObj(p.metadata) && p.metadata.line === ligneId);
  const reference = pi && txt(pi.id);
  return reference ? { reference, montant_cents: nb(pi.amount_received) ?? 0 } : null;
}

// Ferme une page de paiement encore ouverte. Faux si elle ne l'était plus (payée entre-temps, par exemple).
async function fermerSession(id: string): Promise<boolean> {
  try { await ecrireStripe(`/checkout/sessions/${encodeURIComponent(id)}/expire`); return true; }
  catch (e) { if (e instanceof ErreurStripe && e.statut < 500) return false; throw e; }
}

// La carte gardée devient celle des factures du client : changer de carte dans le portail de Stripe la remplace
// partout, ce que ne ferait pas une carte posée sur chaque abonnement.
export async function carteParDefaut(client: string, moyen: string): Promise<void> {
  await ecrireStripe(`/customers/${encodeURIComponent(client)}`, { 'invoice_settings[default_payment_method]': moyen });
}

export const stripe: FournisseurVentes = {
  id: 'stripe',

  async payer(d) {
    await verifier();
    const r = await ouvrirCheckout({
      venteId: d.venteId, lignes: d.lignes, devise: d.devise, total: d.total_cents, garder: d.garderCarte, mention: d.mention,
      expire: d.expire, retour: d.retour, email: d.email, client: null, idempotence: `caisse:${d.caisseId}:${d.tentative}`,
    });
    return { etat: 'rediriger', ...r };
  },

  async debiter(d) {
    await verifier();
    if (!d.client || !d.moyen) return { etat: 'carte' };
    if (d.montant_cents === 0) return { etat: 'paye', reference: '' };
    try {
      const pi = await ecrireStripe('/payment_intents', {
        amount: String(d.montant_cents), currency: d.devise.toLowerCase(), customer: d.client, payment_method: d.moyen,
        'payment_method_types[0]': 'card', off_session: 'true', confirm: 'true', description: d.titre.slice(0, 250),
        'metadata[sale]': d.venteId, 'metadata[line]': d.ligneId,
      }, { idempotence: `offre:${d.ligneId}:${d.tentative}` });
      const ref = txt(pi.id);
      if (txt(pi.status) === 'succeeded' && ref) return { etat: 'paye', reference: ref };
      if (ref) await annulerIntention(ref);
      return { etat: 'carte' };
    } catch (e) {
      if (!(e instanceof ErreurStripe) || e.statut >= 500 || e.statut === 429 || e.statut === 409) throw e;
      if (e.intention) await annulerIntention(e.intention);
      if (e.code === 'authentication_required' || e.refus === 'authentication_required') return { etat: 'carte' };
      if (e.statut === 402 || e.code === 'amount_too_small') return { etat: 'refuse', message: direRefus(e) };
      // Carte détachée, client supprimé, clé changée : la carte gardée ne sert plus, il faut en redemander une.
      if (e.code === 'resource_missing' || e.code === 'payment_method_unactivated') return { etat: 'carte' };
      throw e;
    }
  },

  async pageDeSecours(d: DemandeDebit) {
    await verifier();
    return ouvrirCheckout({
      venteId: d.venteId, ligneId: d.ligneId, lignes: [{ titre: d.titre, montant_cents: d.montant_cents }], devise: d.devise, total: d.montant_cents,
      garder: true, mention: d.mention, expire: d.expire, retour: d.retour, email: d.email, client: d.client, idempotence: `secours:${d.ligneId}:${d.tentative}`,
    });
  },

  pages: { lire: lireSession, fermer: fermerSession },
  debitDeLaLigne,

  async rembourser(d) {
    try {
      const r = await ecrireStripe('/refunds', {
        payment_intent: d.reference, amount: String(d.montant_cents), 'metadata[refund]': d.remboursementId,
      }, { idempotence: `remboursement:${d.remboursementId}` });
      const ref = txt(r.id);
      if (!ref || txt(r.status) === 'failed' || txt(r.status) === 'canceled') throw new ErreurVente('Stripe couldn’t refund this payment. Check it in your Stripe dashboard.');
      return { reference: ref };
    } catch (e) {
      if (e instanceof ErreurStripe && e.code === 'charge_already_refunded') throw new ErreurVente('This payment is already refunded at Stripe.');
      if (e instanceof ErreurStripe && e.statut < 500) throw new ErreurVente('Stripe refused this refund. Check the payment in your Stripe dashboard.');
      throw e;
    }
  },

  async ouvrirAbonnement(a: AbonnementAOuvrir) {
    if (!a.client) throw new Error('No Stripe customer for this subscription.');
    const produit = await produitStripe(a.offerId, a.titre);
    const corps: Record<string, string> = {
      customer: a.client,
      'items[0][price_data][currency]': a.devise.toLowerCase(),
      'items[0][price_data][product]': produit,
      'items[0][price_data][unit_amount]': String(a.amount_cents),
      'items[0][price_data][recurring][interval]': a.interval,
      'items[0][price_data][recurring][interval_count]': String(a.interval_count),
      off_session: 'true',
      description: a.titre.slice(0, 250),
      'metadata[subscription]': a.id,
    };
    if (a.essai) corps.trial_end = unix(a.premier);
    else { corps.billing_cycle_anchor = unix(a.premier); corps.proration_behavior = 'none'; }
    if (a.paiementsRestants !== null) corps.cancel_at = unix(ajouterIntervalle(a.premier, a.interval as Intervalle, a.interval_count * a.paiementsRestants));
    const s = await ecrireStripe('/subscriptions', corps, { idempotence: `abonnement:${a.id}` });
    const ref = txt(s.id);
    if (!ref) throw new Error('Stripe returned no subscription.');
    if (a.next_discount_cents > 0) {
      await ecrireStripe('/invoiceitems', {
        customer: a.client, subscription: ref, amount: String(-a.next_discount_cents), currency: a.devise.toLowerCase(), description: 'Discount',
      }, { idempotence: `remise:${a.id}` });
    }
    return ref;
  },

  async resilier(reference, quand) {
    try {
      if (quand === 'maintenant') await ecrireStripe(`/subscriptions/${encodeURIComponent(reference)}`, {}, { methode: 'DELETE' });
      else await ecrireStripe(`/subscriptions/${encodeURIComponent(reference)}`, { cancel_at_period_end: 'true' });
    } catch (e) {
      // Déjà arrêté chez Stripe : c'est ce qu'on voulait.
      if (e instanceof ErreurStripe && e.code === 'resource_missing') return;
      throw e;
    }
  },

  async pageCarte({ client, retour }) {
    if (!client) return null;
    const s = await ecrireStripe('/billing_portal/sessions', {
      customer: client, return_url: absolu(retour), 'flow_data[type]': 'payment_method_update',
      'flow_data[after_completion][type]': 'redirect', 'flow_data[after_completion][redirect][return_url]': absolu(retour),
    });
    const url = txt(s.url);
    return url && url.startsWith('https://billing.stripe.com/') ? url : null;
  },

  async remboursements(debit) {
    return liste(await stripeApi(`/refunds?payment_intent=${encodeURIComponent(debit)}&limit=100`))
      .filter((r) => txt(r.status) === 'succeeded' || txt(r.status) === 'pending')
      .map((r) => ({ reference: txt(r.id) ?? '', montant_cents: nb(r.amount) ?? 0, notre: estObj(r.metadata) ? txt(r.metadata.refund) : null })).filter((r) => r.reference);
  },

  async litige(id) {
    const d = await stripeApi(`/disputes/${encodeURIComponent(id)}`);
    const statut = txt(d.status) ?? '';
    return {
      debit: idDe(d.payment_intent), reference: txt(d.id) ?? id, montant_cents: nb(d.amount) ?? 0,
      etat: statut.startsWith('warning_') ? 'question' : statut === 'won' ? 'won' : statut === 'lost' ? 'lost' : 'open',
    };
  },
};

// Une intention que la banque a refusée ne doit plus pouvoir aboutir plus tard : on la ferme (sans bloquer si c'est déjà fait).
async function annulerIntention(ref: string): Promise<void> {
  await ecrireStripe(`/payment_intents/${encodeURIComponent(ref)}/cancel`).catch((e) => console.error('[ventes stripe]', (e as Error).message));
}

export const finDePeriode = (s: Record<string, unknown>): Date | null => {
  const ligne = estObj(s.items) && Array.isArray(s.items.data) ? s.items.data.filter(estObj)[0] ?? {} : {};
  return dateUnix(s.current_period_end) ?? dateUnix(ligne.current_period_end);
};
