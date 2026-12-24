// La vie d'un abonnement ou d'un paiement en plusieurs fois après l'achat : renouvellements, échecs et reprises,
// résiliation, dernière échéance, changement de carte.
//
// Deux façons de renouveler :
// - Stripe encaisse lui-même et prévient par webhook : synchroniserAbonnement() relit l'abonnement et ses factures chez
//   Stripe et en déduit tout. L'ordre et les doublons des événements n'ont donc aucun effet.
// - Par Whop, en mode d'essai, ou quand il n'y a plus rien à payer (remise de 100 %), le studio renouvelle par une
//   tâche : il réserve l'échéance, débite la carte gardée, puis écrit le résultat. Chaque débit porte un numéro, gardé
//   tant que sa réponse n'est pas connue : une coupure retrouve le débit parti au lieu d'en lancer un deuxième.
import 'server-only';
import { q, one, tx } from '../../db';
import { stripeApi } from '../../paiements/stripe';
import { emettre } from '../evenements';
import { planifier } from '../taches';
import { majAcces } from './acces';
import { ajouterIntervalle, type Intervalle } from './calcul';
import { annoncerDebits, ecrireDebit } from './confirmation';
import { fournisseurVentes } from './fournisseurs';
import { REFUS, renouvellementRefuse } from './fournisseurs/essai';
import { finDePeriode } from './fournisseurs/stripe';
import { ErreurStripe, dateUnix, direRefus, ecrireStripe, estObj, idDe, liste, nb, txt, type Obj } from './fournisseurs/stripe-api';
import { ErreurVente, type IdFournisseur, type ResultatPrelevement } from './fournisseurs/types';
import type { Finalisation } from './caisse';
import type { Requete } from './lecture';
import { essaiPermis } from './reglages';
import { envoyerArret, envoyerEchec } from './recu';

const JOUR = 86400e3;
// Les jours d'attente avant chaque nouvel essai d'un paiement refusé ; après le dernier, l'abonnement s'arrête.
export const REPRISES_JOURS = [1, 3, 5, 7];
// Quand Stripe n'annonce plus de nouvel essai, le client garde ces jours pour changer de carte avant l'arrêt.
const GRACE_JOURS = 7;

export interface Abonnement {
  id: string; sale_id: string; sale_item_id: string; contact_id: string; provider_ref: string | null; status: string; amount_cents: number; currency: string;
  interval: Intervalle; interval_count: number; installments_total: number | null; installments_paid: number; current_period_end: Date | null; failed_attempts: number;
  next_retry_at: Date | null; cancel_at: Date | null; canceled_at: Date | null; next_discount_cents: number; titre: string; offer_id: string | null; provider: IdFournisseur; test: boolean;
  moyen: string | null; client: string | null; ancre: string | null; charge_attempt: number; charging_at: Date | null; charging_until: Date | null;
}
const LECTURE = `select a.*, i.title as titre, i.offer_id, i.plan->>'first_at' as ancre, s.provider, s.test, c.payment_method_ref as moyen, c.customer_ref as client
  from subscriptions a join sale_items i on i.id = a.sale_item_id join sales s on s.id = a.sale_id left join checkouts c on c.sale_id = s.id`;
export const lireAbonnement = (id: string): Promise<Abonnement | null> => one<Abonnement>(`${LECTURE} where a.id = $1`, [id]);

const vivant = (s: string) => s !== 'canceled' && s !== 'completed';
// Un abonnement jamais ouvert chez Stripe et résilié entre-temps se termine aussi ici.
const gereParLeStudio = (a: Abonnement) => a.provider !== 'stripe' || a.amount_cents === 0 || (!a.provider_ref && a.status === 'canceling');

// La fin de période qui suit, comptée depuis la première échéance : un 31 ne glisse pas au 28 pour toujours.
export function periodeSuivante(ancre: Date, fin: Date, intervalle: Intervalle, nombre: number): Date {
  for (let k = 1; k < 5000; k++) {
    const d = ajouterIntervalle(ancre, intervalle, nombre * k);
    if (d.getTime() > fin.getTime()) return d;
  }
  return ajouterIntervalle(fin, intervalle, nombre);
}

// Une tâche par échéance : celle qui s'exécute peut planifier la suivante sans se remplacer elle-même.
const planifierRenouvellement = (id: string, quand: Date, marque: string) => planifier('ventes.renouveler', { subscription_id: id }, quand, `ventes.renouveler:${id}:${marque}`);

type Suite = { faits: 'renouvele'; debit: string | null } | { faits: 'echec'; prochain: Date | null; essai: number; message: string } | { faits: 'refus'; message: string } | { faits: 'encaisse' | 'fini' | 'arrete' | 'rien' | 'occupe' };
interface Depart { a: Abonnement; fin: Date; du: number; numero: number; partie: Date | null; relire: boolean }
const ENCORE = 'Your payment is still being processed. Wait a moment before trying again.';

/**
 * Renouvelle un abonnement tenu par le studio quand son échéance est passée. Rejouable. `present` : le client paie
 * lui-même son retard ; un refus lui est rendu, sans compter dans les reprises. `reference` : le débit qu'il vient de payer.
 */
export async function renouveler(id: string, present = false, reference: string | null = null): Promise<string | null> {
  const avant = await lireAbonnement(id);
  if (!avant || !gereParLeStudio(avant)) return null;
  const p = await tx((t: Requete) => prendre(t, id, present));
  let r: Suite;
  if ('faits' in p) r = p;
  else {
    let resultat: ResultatPrelevement;
    try {
      resultat = reference ? { etat: 'paye', reference } : await debiterEcheance(p, present);
      if (resultat.etat === 'en_cours') throw present ? new ErreurVente(ENCORE) : new Error('Payment still being decided.');
      if (resultat.etat === 'confirmer') throw Object.assign(new ErreurVente('Your bank asks you to confirm this payment.'), { page: resultat.url });
    } catch (e) {
      await q(`update subscriptions set charging_until = null where id = $1`, [id]);
      await planifierRenouvellement(id, new Date(Date.now() + 6 * 3600e3), 'reprise');
      throw e;
    }
    const fait = resultat;
    r = await tx((t: Requete) => ecrireEcheance(t, p, fait, present));
  }
  if (r.faits === 'occupe') {
    await planifierRenouvellement(id, new Date(Date.now() + 600e3), 'reprise');
    if (present) throw new ErreurVente(ENCORE);
    return null;
  }
  const a = (await lireAbonnement(id))!;
  if (r.faits === 'renouvele' || r.faits === 'encaisse') await annoncerDebits(a.sale_id);
  if (r.faits === 'renouvele') await emettre(a.contact_id, 'subscription.renewed', { subscription_id: a.id, offer_id: a.offer_id, charge_id: r.debit });
  if (r.faits === 'echec' || r.faits === 'refus') await emettre(a.contact_id, 'charge.failed', { sale_id: a.sale_id, subscription_id: a.id, failure: r.message });
  if (r.faits === 'echec') {
    if (r.essai === 1) await emettre(a.contact_id, 'subscription.past_due', { subscription_id: a.id, offer_id: a.offer_id });
    if (r.prochain) await envoyerEchec(de(a), r.prochain, `${a.id}:${new Date(a.current_period_end!).getTime()}:${r.essai}`);
  }
  if (a.status === 'canceled' && (r.faits === 'echec' || r.faits === 'arrete')) await apresArret(a, r.faits === 'echec');
  // L'échéance suivante, y compris quand ce passage rejoue une tâche coupée en route.
  if (a.status === 'past_due' && a.next_retry_at) await planifierRenouvellement(a.id, new Date(a.next_retry_at), `${new Date(a.next_retry_at).getTime()}`);
  else if (vivant(a.status) && a.current_period_end) await planifierRenouvellement(a.id, new Date(a.current_period_end), `${new Date(a.current_period_end).getTime()}`);
  return r.faits === 'refus' ? r.message : null;
}

// L'échéance est-elle due ? Si oui, ce passage la réserve : un autre qui arrive en même temps ne débite pas.
async function prendre(t: Requete, id: string, present: boolean): Promise<Suite | Depart> {
  await t(`select id from subscriptions where id = $1 for update`, [id]);
  const [a] = await t<Abonnement>(`${LECTURE} where a.id = $1`, [id]);
  if (a.charging_until && new Date(a.charging_until).getTime() > Date.now()) return { faits: 'occupe' };
  const partie = a.charging_at ? new Date(a.charging_at) : null;
  if (!a.current_period_end || (!vivant(a.status) && !partie)) return { faits: 'rien' };
  if (!partie) {
    const echeance = a.status === 'past_due' ? a.next_retry_at : a.current_period_end;
    if (present ? a.status !== 'past_due' : !echeance || new Date(echeance).getTime() > Date.now() + 5000) return { faits: 'rien' };
    if (a.status === 'canceling') {
      await t(`update subscriptions set status = 'canceled', canceled_at = now() where id = $1`, [id]);
      return { faits: 'arrete' };
    }
  }
  const numero = partie ? a.charge_attempt : a.charge_attempt + 1;
  await t(`update subscriptions set charge_attempt = $2, charging_at = coalesce(charging_at, now()), charging_until = now() + interval '4 minutes' where id = $1`, [id, numero]);
  return { a, fin: new Date(a.current_period_end), du: Math.max(0, a.amount_cents - a.next_discount_cents), numero, partie, relire: a.status === 'canceling' || !vivant(a.status) };
}

async function debiterEcheance(p: Depart, present: boolean): Promise<ResultatPrelevement> {
  const { a } = p;
  if (p.du === 0) return { etat: 'paye', reference: null };
  if (a.provider === 'test') return renouvellementRefuse(a.moyen) ? { etat: 'refuse', message: REFUS } : { etat: 'paye', reference: `essai_${a.id}_${p.fin.getTime()}` };
  const f = fournisseurVentes(a.provider);
  if (!f.prelever) throw new Error(`${a.provider} doesn't charge renewals here.`);
  return f.prelever({
    abonnementId: a.id, venteId: a.sale_id, titre: a.titre, devise: a.currency, montant_cents: p.du, echeance: p.fin, numero: p.numero, present,
    relire: p.relire, client: a.client, moyen: a.moyen, partie: p.partie,
  });
}

async function ecrireEcheance(t: Requete, p: Depart, resultat: Extract<ResultatPrelevement, { etat: 'paye' | 'refuse' }>, present: boolean): Promise<Suite> {
  const { fin, du } = p;
  await t(`select id from sales where id = $1 for update`, [p.a.sale_id]);
  await t(`select id from subscriptions where id = $1 for update`, [p.a.id]);
  const [a] = await t<Abonnement>(`${LECTURE} where a.id = $1`, [p.a.id]);
  // Un autre passage a déjà écrit cette échéance.
  if (!a.charging_at || a.charge_attempt !== p.numero || new Date(a.current_period_end!).getTime() !== fin.getTime()) return { faits: 'rien' };
  await t(`update subscriptions set charging_at = null, charging_until = null where id = $1`, [a.id]);
  const kind = a.installments_total === null ? 'renewal' : 'installment';
  if (resultat.etat === 'refuse') {
    if (!p.relire || vivant(a.status)) await t(`insert into charges (sale_id, subscription_id, provider_ref, amount_cents, currency, status, failure, kind) values ($1,$2,$3,$4,$5,'failed',$6,$7) on conflict (provider_ref) do nothing`,
      [a.sale_id, a.id, `echec_${a.id}_${p.numero}`, du, a.currency, resultat.message.slice(0, 300), kind]);
    if (!vivant(a.status)) return { faits: 'rien' };
    if (a.status === 'canceling') {
      await t(`update subscriptions set status = 'canceled', canceled_at = now() where id = $1`, [a.id]);
      return { faits: 'arrete' };
    }
    if (present) return { faits: 'refus', message: resultat.message };
    const essai = a.failed_attempts + 1;
    const prochain = essai <= REPRISES_JOURS.length ? new Date(Date.now() + REPRISES_JOURS[essai - 1] * JOUR) : null;
    await t(`update subscriptions set status = $2, failed_attempts = $3, next_retry_at = $4, canceled_at = case when $2 = 'canceled' then now() end where id = $1`,
      [a.id, prochain ? 'past_due' : 'canceled', essai, prochain?.toISOString() ?? null]);
    return { faits: 'echec', prochain, essai, message: resultat.message };
  }
  const debit = du > 0 ? await ecrireDebit(t, { saleId: a.sale_id, subscriptionId: a.id, reference: resultat.reference, montant: du, devise: a.currency, kind, parts: [{ ligne: a.sale_item_id, montant: du }] }) : null;
  // Ce débit a déjà payé une autre échéance (une ancienne page rouverte) : il n'en paie pas deux.
  if (du > 0 && !debit) return { faits: 'rien' };
  // Arrêté pendant que la banque répondait : le débit est noté, et peut être remboursé.
  if (!vivant(a.status)) return { faits: 'encaisse' };
  const payes = a.installments_paid + 1;
  const termine = a.installments_total !== null && payes >= a.installments_total;
  const suivante = termine ? fin : periodeSuivante(new Date(a.ancre ?? fin), fin, a.interval, a.interval_count);
  const statut = termine ? 'completed' : a.status === 'canceling' ? 'canceling' : 'active';
  await t(`update subscriptions set status = $2, installments_paid = $3, next_discount_cents = 0, failed_attempts = 0, next_retry_at = null, current_period_end = $4,
             cancel_at = case when $2 = 'canceling' then $4::timestamptz end where id = $1`,
    [a.id, statut, a.installments_total === null ? a.installments_paid : payes, suivante.toISOString()]);
  return termine && !debit ? { faits: 'fini' } : { faits: 'renouvele', debit };
}

const de = (a: Abonnement) => ({ id: a.id, contact_id: a.contact_id, titre: a.titre, montant_cents: Math.max(0, a.amount_cents - a.next_discount_cents), devise: a.currency });

async function apresArret(a: Abonnement, impaye: boolean): Promise<void> {
  await majAcces(a.sale_item_id);
  await emettre(a.contact_id, 'subscription.canceled', { subscription_id: a.id, offer_id: a.offer_id });
  await envoyerArret(de(a), impaye);
}

// ── Stripe ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Relit un abonnement et ses factures chez Stripe, et met le studio d'accord. Rejouable, dans n'importe quel ordre. */
export async function synchroniserAbonnement(id: string): Promise<void> {
  const avant = await lireAbonnement(id);
  if (!avant?.provider_ref || avant.provider !== 'stripe') return;
  const ref = encodeURIComponent(avant.provider_ref);
  const [sub, rep] = [await stripeApi(`/subscriptions/${ref}`), await stripeApi(`/invoices?subscription=${ref}&limit=100&expand[]=data.payment_intent`)];
  const factures = liste(rep).sort((x, y) => (nb(x.created) ?? 0) - (nb(y.created) ?? 0));
  const payees = factures.filter((f) => txt(f.status) === 'paid');
  // Les paiements comptés d'un achat en plusieurs fois : les factures d'échéance, même ramenées à 0 par une remise.
  const echeances = payees.filter((f) => txt(f.billing_reason) === 'subscription_cycle').length;
  const ouverte = factures.filter((f) => txt(f.status) === 'open' && f.attempted === true).at(-1) ?? null;
  const prochain = ouverte ? dateUnix(ouverte.next_payment_attempt) : null;

  const r = await tx(async (t: Requete) => {
    await t(`select id from sales where id = $1 for update`, [avant.sale_id]);
    await t(`select id from subscriptions where id = $1 for update`, [id]);
    const [a] = await t<Abonnement>(`${LECTURE} where a.id = $1`, [id]);
    const kind = a.installments_total === null ? 'renewal' : 'installment';
    const nouveaux: string[] = [];
    for (const f of payees) {
      const montant = nb(f.amount_paid) ?? 0;
      // La référence du débit est celle de son paiement : c'est elle que portent les remboursements et les litiges.
      const reference = idDe(f.payment_intent) ?? txt(f.id);
      if (montant <= 0 || !reference) continue;
      const quand = estObj(f.status_transitions) ? dateUnix(f.status_transitions.paid_at) : null;
      const c = await ecrireDebit(t, { saleId: a.sale_id, subscriptionId: a.id, reference, montant, devise: (txt(f.currency) ?? a.currency).toUpperCase(), kind, parts: [{ ligne: a.sale_item_id, montant }], date: quand ?? undefined });
      if (c) nouveaux.push(c);
    }
    let echec: string | null = null;
    const essais = ouverte ? nb(ouverte.attempt_count) ?? 1 : 0;
    if (ouverte) {
      const pi = estObj(ouverte.payment_intent) ? ouverte.payment_intent : {};
      const e = estObj(pi.last_payment_error) ? pi.last_payment_error : {};
      const motif = direRefus(new ErreurStripe(402, '', txt(e.code), txt(e.decline_code), null, null));
      const [c] = await t<{ id: string }>(
        `insert into charges (sale_id, subscription_id, provider_ref, amount_cents, currency, status, failure, kind) values ($1,$2,$3,$4,$5,'failed',$6,$7) on conflict (provider_ref) do nothing returning id`,
        [a.sale_id, a.id, `${txt(ouverte.id)}:${essais}`, nb(ouverte.amount_due) ?? a.amount_cents, a.currency, motif, kind]);
      if (c) echec = motif;
    }
    const payes = a.installments_total === null ? a.installments_paid : Math.min(a.installments_total, (await payesAuDepart(t, a)) + echeances);
    const statut = etatDe(a, sub, payes, ouverte !== null);
    await t(`update subscriptions set status = $2, installments_paid = $3, current_period_end = coalesce($4, current_period_end), failed_attempts = $5, next_retry_at = $6, cancel_at = $7,
               next_discount_cents = case when $8 then 0 else next_discount_cents end, canceled_at = case when $2 = 'canceled' then coalesce(canceled_at, now()) end where id = $1`,
      [id, statut, payes, (vivant(statut) ? finDePeriode(sub) : null)?.toISOString() ?? null, statut === 'past_due' ? essais : 0, statut === 'past_due' ? prochain?.toISOString() ?? null : null,
        statut === 'canceling' ? (dateUnix(sub.cancel_at) ?? finDePeriode(sub))?.toISOString() ?? null : null, echeances > 0]);
    return { de: a.status, vers: statut, nouveaux, echec, essais };
  });

  // Tout est payé : l'abonnement s'arrête chez Stripe avant qu'une échéance de trop ne parte.
  const statutStripe = txt(sub.status);
  if (r.vers === 'completed' && statutStripe !== 'canceled') await fournisseurVentes('stripe').resilier(avant.provider_ref, 'maintenant');
  const a = (await lireAbonnement(id))!;
  await annoncerDebits(a.sale_id);
  for (const c of r.nouveaux) await emettre(a.contact_id, 'subscription.renewed', { subscription_id: a.id, offer_id: a.offer_id, charge_id: c });
  if (r.echec) {
    await emettre(a.contact_id, 'charge.failed', { sale_id: a.sale_id, subscription_id: a.id, failure: r.echec });
    if (r.vers === 'past_due') await envoyerEchec(de(a), prochain, `${txt(ouverte!.id)}:${r.essais}`);
  }
  if (r.vers === 'past_due' && r.de !== 'past_due') await emettre(a.contact_id, 'subscription.past_due', { subscription_id: a.id, offer_id: a.offer_id });
  if (r.vers === 'canceled' && r.de !== 'canceled') await apresArret(a, r.de === 'past_due');
  else await majAcces(a.sale_item_id);
  if (vivant(r.vers)) {
    // Un filet au cas où un webhook se perdrait : on relit un jour après l'échéance, ou à la fin du délai de grâce.
    const creee = ouverte ? dateUnix(ouverte.created) : null;
    const quand = r.vers === 'past_due' ? prochain ?? new Date((creee?.getTime() ?? Date.now()) + GRACE_JOURS * JOUR) : a.current_period_end ? new Date(a.current_period_end) : null;
    if (quand) {
      const t = Math.max(quand.getTime() + (r.vers === 'past_due' && !prochain ? 0 : JOUR), Date.now() + 3600e3);
      await planifier('ventes.verifier_abonnement', { subscription_id: a.id }, new Date(t), `ventes.verifier_abonnement:${a.id}:${quand.getTime()}`);
    }
  } else await q(`delete from jobs where done_at is null and locked_until is null and cle like $1`, [`ventes.verifier_abonnement:${a.id}%`]);
  // Plus aucun essai prévu et le délai de grâce est passé : l'abonnement s'arrête.
  if (r.vers === 'past_due' && !prochain && ouverte && Date.now() >= (dateUnix(ouverte.created)?.getTime() ?? Date.now()) + GRACE_JOURS * JOUR) {
    await fournisseurVentes('stripe').resilier(avant.provider_ref, 'maintenant');
    await arreterIci(a.id, true);
  }
}

// Combien d'échéances le bon de commande a déjà encaissées : une, sauf pendant un essai gratuit.
async function payesAuDepart(t: Requete, a: Abonnement): Promise<number> {
  const [p] = await t<{ trial: boolean }>(`select coalesce((plan->>'trial')::boolean, false) as trial from sale_items where id = $1`, [a.sale_item_id]);
  return p?.trial ? 0 : 1;
}

function etatDe(a: Abonnement, sub: Obj, payes: number, impayee: boolean): string {
  if (a.status === 'canceled' || a.status === 'completed') return a.status;
  if (a.installments_total !== null && payes >= a.installments_total) return 'completed';
  const s = txt(sub.status);
  if (s === 'canceled' || s === 'incomplete_expired') return 'canceled';
  if (s === 'past_due' || s === 'unpaid' || (impayee && s !== 'trialing')) return 'past_due';
  // cancel_at est posé dès le départ sur un paiement en plusieurs fois : ce n'est pas une résiliation.
  if (sub.cancel_at_period_end === true || (a.installments_total === null && nb(sub.cancel_at) !== null)) return 'canceling';
  // Un état qu'on ne connaît pas ne rend pas un abonnement actif : il garde celui qu'il avait.
  return s === 'active' || s === 'trialing' ? s : a.status;
}

async function arreterIci(id: string, impaye: boolean): Promise<void> {
  const r = await one(`update subscriptions set status = 'canceled', canceled_at = now(), next_retry_at = null where id = $1 and status not in ('canceled','completed') returning id`, [id]);
  if (r) await apresArret((await lireAbonnement(id))!, impaye);
}

// ── Ce que l'administrateur et le client peuvent faire ──────────────────────────────────────────────────────

/** Arrête un abonnement : à la fin de la période déjà payée, ou tout de suite (l'accès se ferme aussitôt). */
export async function resilierAbonnement(id: string, quand: 'periode' | 'maintenant'): Promise<void> {
  const a = await lireAbonnement(id);
  if (!a || !vivant(a.status)) throw new ErreurVente('This subscription has already ended.');
  // Une période impayée n'est pas due : la fin de période est déjà passée.
  const net = quand === 'maintenant' || a.status === 'past_due' ? 'maintenant' : 'periode';
  if (a.provider_ref) {
    await fournisseurVentes('stripe').resilier(a.provider_ref, net);
    if (net === 'periode') { await synchroniserAbonnement(id); return; }
    await arreterIci(id, false);
    return;
  }
  if (net === 'maintenant') { await arreterIci(id, false); await q(`delete from jobs where done_at is null and locked_until is null and cle like $1`, [`ventes.renouveler:${id}%`]); return; }
  await q(`update subscriptions set status = 'canceling', cancel_at = current_period_end where id = $1 and status in ('trialing','active')`, [id]);
  if (a.current_period_end) await planifierRenouvellement(id, new Date(a.current_period_end), `${new Date(a.current_period_end).getTime()}`);
}

/** La page du prestataire pour changer de carte ; null en mode d'essai, où le studio montre son propre formulaire. */
export const pageCarte = (a: Abonnement, retour: string): Promise<string | null> =>
  fournisseurVentes(a.provider).pageCarte({ client: a.client, abonnementId: a.id, venteId: a.sale_id, titre: a.titre, devise: a.currency, retour });

export async function changerCarteEssai(a: Abonnement, carte: 'ok' | 'refus' | 'renouvellement'): Promise<void> {
  if (a.provider !== 'test' || !(await essaiPermis())) throw new ErreurVente('This subscription can’t be updated here.');
  if (carte === 'refus') throw new ErreurVente(REFUS, 'carte');
  await q(`update checkouts set payment_method_ref = $2 where sale_id = $1`, [a.sale_id, `essai:${carte}`]);
  if (a.status === 'past_due') await payerRetard(a);
}

/** La page de carte d'un abonnement payé par Whop : garde la nouvelle carte, et règle le retard s'il y en a un. */
export async function carteChangee(session: string): Promise<Finalisation> {
  const p = await one<{ subscription_id: string; provider: string }>(
    `select p.subscription_id, s.provider from whop_pages p join sales s on s.id = p.sale_id where p.id = $1 and p.subscription_id is not null`, [session]);
  if (!p) return { etat: 'inconnue' };
  const base = { abonnementId: p.subscription_id, url: `/paiement/whop?s=${session}` };
  const s = await fournisseurVentes(p.provider).pages!.lire(session);
  if (s.etat !== 'enregistree' && s.etat !== 'payee') return { etat: s.etat, ...base };
  if (s.etat === 'enregistree' && (!s.client || !s.moyen)) throw new Error(`Page ${session}: the card wasn't saved.`);
  // Une seule fois par page : l'ancienne page rouverte plus tard ne remet pas l'ancienne carte.
  const neuve = await one(
    `with p as (update whop_pages set closed_at = now(), metadata = metadata || '{"applied": true}'::jsonb where id = $1 and not (metadata ? 'applied') returning sale_id)
     update checkouts set customer_ref = coalesce($2, customer_ref), payment_method_ref = coalesce($3, payment_method_ref) where sale_id in (select sale_id from p) returning id`, [session, s.client, s.moyen]);
  if (s.etat === 'payee') await renouveler(p.subscription_id, true, s.reference);
  else if (neuve) {
    // La carte est gardée même si le retard ne passe pas : la page de l'abonnement le dit et propose de payer.
    try { await payerRetard((await lireAbonnement(p.subscription_id))!); } catch (e) { if (!(e instanceof ErreurVente)) throw e; }
  }
  return { etat: 'payee', ...base };
}

/** Le client paie tout de suite l'échéance en retard. */
export async function payerRetard(a: Abonnement): Promise<void> {
  if (a.status !== 'past_due') return;
  if (gereParLeStudio(a)) {
    let refus: string | null;
    try { refus = await renouveler(a.id, true); } catch (e) {
      if (e instanceof ErreurVente) throw e;
      console.error('[ventes]', (e as Error).message);
      throw new ErreurVente('We couldn’t confirm the payment. Try again: you won’t be charged twice.');
    }
    if (refus) throw new ErreurVente(refus, 'carte');
    return;
  }
  if (!a.provider_ref) return;
  const f = liste(await stripeApi(`/invoices?subscription=${encodeURIComponent(a.provider_ref)}&status=open&limit=1`))[0];
  const id = f && txt(f.id);
  try {
    if (id) await ecrireStripe(`/invoices/${encodeURIComponent(id)}/pay`, {});
  } catch (e) {
    if (!(e instanceof ErreurStripe) || e.statut >= 500) throw e;
    if (e.code !== 'invoice_already_paid') {
      const page = f && txt(f.hosted_invoice_url);
      // La banque veut voir le client : la facture a sa propre page de paiement chez Stripe.
      if ((e.code === 'invoice_payment_intent_requires_action' || e.refus === 'authentication_required' || e.code === 'authentication_required') && page?.startsWith('https://invoice.stripe.com/')) throw Object.assign(new ErreurVente('Your bank asks you to confirm this payment.'), { page });
      throw new ErreurVente(direRefus(e));
    }
  }
  await synchroniserAbonnement(a.id);
}

/** Arrête l'abonnement d'une ligne remboursée en entier, s'il court encore. */
export async function arreterAbonnementDe(ligneId: string): Promise<void> {
  const a = await one<{ id: string; status: string }>(`select id, status from subscriptions where sale_item_id = $1`, [ligneId]);
  if (a && vivant(a.status)) await resilierAbonnement(a.id, 'maintenant');
}
