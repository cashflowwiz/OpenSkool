// Un paiement réussi devient une vente : les lignes, le débit, les abonnements, le coupon, puis ce que l'acheteur reçoit.
//
// Le retour du navigateur, le webhook et la tâche de reprise arrivent ici dans n'importe quel ordre, parfois ensemble :
// - la confirmation est une transaction sous le verrou de la vente ; seul le premier passage écrit ;
// - la livraison (accès, tags, séquences, événements) est réservée ligne par ligne ; une tâche écrite dans la même
//   transaction la reprend si le serveur s'arrête entre les deux.
import 'server-only';
import { q, one, tx } from '../../db';
import { enregistrerContact } from '../contacts';
import { emettre } from '../evenements';
import { annuler, planifier } from '../taches';
import { majAcces } from './acces';
import type { Suite } from './calcul';
import { fournisseurVentes } from './fournisseurs';
import { carteParDefaut } from './fournisseurs/stripe';
import type { IdFournisseur } from './fournisseurs/types';
import { enProduction, lireReglagesVentes } from './reglages';
import { planifierRecu } from './recu';
import type { Requete } from './lecture';

export const planifierDans = async (t: Requete, kind: string, payload: object, quand: Date, cle: string): Promise<void> => {
  await t(`insert into jobs (kind, payload, run_at, cle) values ($1, $2::text::jsonb, $3, $4) on conflict (cle) where done_at is null do nothing`,
    [kind, JSON.stringify(payload), quand.toISOString(), cle]);
};
const dans = (secondes: number) => new Date(Date.now() + secondes * 1000);

export interface Paiement {
  /** L'identifiant du débit chez le prestataire ; null quand rien n'était dû. */
  reference: string | null;
  montant_cents: number;
  client?: string | null;
  moyen?: string | null;
}

interface LigneEnBase {
  id: string; price_id: string | null; offer_id: string | null; role: string; amount_cents: number; discount_cents: number; plan: Suite | null; title: string;
}

export async function ecrireDebit(t: Requete, d: { saleId: string; subscriptionId?: string | null; reference: string | null; montant: number; devise: string; kind: 'initial' | 'upsell' | 'renewal' | 'installment'; parts: { ligne: string; montant: number }[]; date?: Date }): Promise<string | null> {
  const [c] = await t<{ id: string }>(
    `insert into charges (sale_id, subscription_id, provider_ref, amount_cents, currency, status, kind, at) values ($1,$2,$3,$4,$5,'succeeded',$6,$7)
     on conflict (provider_ref) do nothing returning id`,
    [d.saleId, d.subscriptionId ?? null, d.reference, d.montant, d.devise, d.kind, (d.date ?? new Date()).toISOString()]);
  if (!c) return null;
  for (const p of d.parts) await t(`insert into charge_items (charge_id, sale_item_id, amount_cents) values ($1,$2,$3)`, [c.id, p.ligne, p.montant]);
  return c.id;
}

async function ecrireAbonnement(t: Requete, vente: { id: string; contact_id: string; currency: string }, l: LigneEnBase): Promise<void> {
  if (!l.plan) return;
  const s = l.plan;
  const [a] = await t<{ id: string }>(
    `insert into subscriptions (sale_id, sale_item_id, contact_id, price_id, status, amount_cents, currency, interval, interval_count,
       installments_total, installments_paid, current_period_end, next_discount_cents)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (sale_item_id) do nothing returning id`,
    [vente.id, l.id, vente.contact_id, l.price_id, s.trial ? 'trialing' : 'active', s.amount_cents, vente.currency, s.interval, s.interval_count,
      s.installments_total, s.trial ? 0 : 1, s.first_at, s.next_discount_cents]);
  if (a) await t(`update sale_items set subscription_id = $2 where id = $1`, [l.id, a.id]);
}

/** Le bon de commande est payé (ou rien n'était dû). Vrai si c'est ce passage qui a écrit la vente. */
export async function confirmerVente(saleId: string, p: Paiement): Promise<boolean> {
  const { un_clic_minutes } = await lireReglagesVentes();
  const ecrite = await tx(async (t: Requete) => {
    const [v] = await t<{ id: string; status: string; currency: string; contact_id: string; coupon_id: string | null; test: boolean }>(
      `select id, status, currency, contact_id, coupon_id, test from sales where id = $1 for update`, [saleId]);
    if (!v) throw new Error('Unknown sale.');
    if (v.status !== 'pending' && v.status !== 'failed') return false;
    const lignes = await t<LigneEnBase>(
      `select id, price_id, offer_id, role, amount_cents, discount_cents, plan, title from sale_items where sale_id = $1 and role in ('main','bump') order by position`, [saleId]);
    const du = lignes.reduce((s, l) => s + l.amount_cents - l.discount_cents, 0);
    if (lignes.length === 0 || du !== p.montant_cents) throw new Error(`Sale ${saleId}: ${p.montant_cents} received, ${du} expected.`);
    await t(`update sales set status = 'paid', paid_at = now(), reserved_until = null where id = $1`, [saleId]);
    await t(`update sale_items set status = 'paid', paid_at = now(), reserved_until = null, busy_until = null where sale_id = $1 and role in ('main','bump')`, [saleId]);
    if (du > 0) {
      const c = await ecrireDebit(t, { saleId, reference: p.reference, montant: du, devise: v.currency, kind: 'initial', parts: lignes.map((l) => ({ ligne: l.id, montant: l.amount_cents - l.discount_cents })) });
      if (!c) throw new Error(`Payment ${p.reference} is already attached to another sale.`);
    }
    for (const l of lignes) await ecrireAbonnement(t, v, l);
    // Le coupon compte une fois, quand la vente est payée ; un essai hors développement ne l'use pas.
    if (v.coupon_id && !(v.test && enProduction())) await t(`update coupons set used = used + 1 where id = $1`, [v.coupon_id]);
    await t(`update checkouts set status = 'paid', busy_until = null, customer_ref = coalesce($2, customer_ref), payment_method_ref = coalesce($3, payment_method_ref),
               one_click_until = now() + make_interval(mins => $4) where sale_id = $1`, [saleId, p.client ?? null, p.moyen ?? null, un_clic_minutes]);
    await planifierDans(t, 'ventes.livrer', { sale_id: saleId }, dans(90), `ventes.livrer:${saleId}`);
    return true;
  });
  if (ecrite) { await completerAcheteur(saleId, Boolean(p.reference || p.moyen)); await planifierRecu(saleId, dans(15 * 60)); }
  await livrer(saleId, saleId);
  return ecrite;
}

/** Une offre acceptée après le bon de commande est payée : elle rejoint la même vente. */
export async function confirmerLigne(ligneId: string, p: Paiement): Promise<boolean> {
  const { saleId, ecrite } = await tx(async (t: Requete) => {
    // Toujours la vente d'abord, puis la ligne : deux confirmations ne peuvent pas se bloquer l'une l'autre.
    const [v] = await t<{ id: string; currency: string; contact_id: string }>(
      `select id, currency, contact_id from sales where id = (select sale_id from sale_items where id = $1) for update`, [ligneId]);
    if (!v) throw new Error('Unknown order line.');
    const [l] = await t<LigneEnBase & { status: string; step_id: string | null }>(
      `select id, price_id, offer_id, role, amount_cents, discount_cents, plan, title, status, step_id from sale_items where id = $1`, [ligneId]);
    if (l.status !== 'pending' && l.status !== 'failed') return { saleId: v.id, ecrite: false };
    const du = l.amount_cents - l.discount_cents;
    if (du !== p.montant_cents) throw new Error(`Line ${ligneId}: ${p.montant_cents} received, ${du} expected.`);
    await t(`update sale_items set status = 'paid', paid_at = now(), reserved_until = null, busy_until = null where id = $1`, [ligneId]);
    if (du > 0) {
      const c = await ecrireDebit(t, { saleId: v.id, reference: p.reference, montant: du, devise: v.currency, kind: 'upsell', parts: [{ ligne: ligneId, montant: du }] });
      if (!c) throw new Error(`Payment ${p.reference} is already attached to another sale.`);
    }
    await ecrireAbonnement(t, v, l);
    await t(`update checkouts set customer_ref = coalesce($2, customer_ref), payment_method_ref = coalesce($3, payment_method_ref) where sale_id = $1`, [v.id, p.client ?? null, p.moyen ?? null]);
    if (l.step_id) await t(`insert into upsell_answers (sale_id, step_id, answer) values ($1,$2,'yes') on conflict (sale_id, step_id) do update set answer = 'yes', at = now()`, [v.id, l.step_id]);
    // Remboursée en partie avant l'ajout, la vente garde son état ; remboursée en entier, elle redevient partielle.
    await t(`update sales set status = 'partially_refunded' where id = $1 and status = 'refunded'`, [v.id]);
    await planifierDans(t, 'ventes.livrer', { sale_id: v.id }, dans(90), `ventes.livrer:${ligneId}`);
    return { saleId: v.id, ecrite: true };
  });
  if (ecrite) await planifierRecu(saleId, dans(15 * 60));
  await livrer(saleId, ligneId);
  return ecrite;
}

// La livraison tout de suite ; si elle échoue, la tâche écrite avec la vente la reprendra, et l'acheteur continue.
async function livrer(saleId: string, cle: string): Promise<void> {
  try {
    await livrerVente(saleId);
    await annuler(`ventes.livrer:${cle}`);
  } catch (e) {
    console.error(`[ventes] delivery of ${saleId} will be retried:`, (e as Error).message);
  }
}

export async function livrerVente(saleId: string): Promise<void> {
  let echec: unknown = null;
  const lignes = await q<{ id: string }>(`select id from sale_items where sale_id = $1 and status in ('paid','refunded') and delivered_at is null order by position, created_at`, [saleId]);
  for (const l of lignes) {
    try { await livrerLigne(l.id); } catch (e) { echec = e; }
  }
  await annoncerVente(saleId);
  await annoncerDebits(saleId);
  try { await ouvrirAbonnements(saleId); } catch (e) { echec ??= e; }
  if (echec) throw echec;
  // Une ligne réservée par un autre passage n'est livrée que quand lui a fini : la tâche repassera.
  if (await one(`select 1 from sale_items where sale_id = $1 and status in ('paid','refunded') and delivered_at is null`, [saleId])) throw new Error('Delivery still in progress.');
}

// La commande est payée : le nom tapé complète le contact, et un contact né d'un bon de commande reçoit les e-mails comme
// après une inscription. Une adresse en attente venue d'ailleurs (formulaire à confirmer, import, affilié) n'est levée que
// par un vrai moyen de paiement : n'importe qui peut taper l'adresse d'un autre dans une commande gratuite.
async function completerAcheteur(saleId: string, carte: boolean): Promise<void> {
  const c = await one<{ contact_id: string; email: string; buyer: { first_name?: string; last_name?: string } | null }>(
    `select s.contact_id, k.email, c.buyer from sales s join contacts k on k.id = s.contact_id join checkouts c on c.sale_id = s.id where s.id = $1`, [saleId]);
  if (!c) return;
  if (c.buyer) await enregistrerContact({ email: c.email, first_name: c.buyer.first_name, last_name: c.buyer.last_name });
  await q(`update contacts set email_status = 'active', updated_at = now() where id = $1 and email_status = 'unconfirmed'
             and ($2 or (exists (select 1 from checkouts where contact_id = $1 and buyer ? 'nouveau') and not exists (select 1 from consents where contact_id = $1)))`, [c.contact_id, carte]);
}

async function livrerLigne(id: string): Promise<void> {
  const l = await one<{ id: string; sale_id: string; role: string; step_id: string | null; offer_id: string | null; price_id: string | null; amount_cents: number; discount_cents: number; contact_id: string; currency: string; abonnement: string | null }>(
    `update sale_items i set claimed_at = now() from sales s
     where i.id = $1 and s.id = i.sale_id and i.delivered_at is null and (i.claimed_at is null or i.claimed_at < now() - interval '1 minute')
     returning i.id, i.sale_id, i.role, i.step_id, i.offer_id, i.price_id, i.amount_cents, i.discount_cents, s.contact_id, s.currency,
       (select a.id from subscriptions a where a.sale_item_id = i.id) as abonnement`, [id]);
  if (!l) return;
  try {
    await majAcces(l.id, true);
    await emettre(l.contact_id, 'offer.purchased', { sale_id: l.sale_id, offer_id: l.offer_id, price_id: l.price_id, role: l.role, amount_cents: l.amount_cents - l.discount_cents, currency: l.currency });
    if (l.role === 'upsell' || l.role === 'downsell') await emettre(l.contact_id, 'upsell.accepted', { sale_id: l.sale_id, step_id: l.step_id, offer_id: l.offer_id });
    if (l.abonnement) await emettre(l.contact_id, 'subscription.started', { subscription_id: l.abonnement, offer_id: l.offer_id });
    await q(`update sale_items set delivered_at = now(), claimed_at = null where id = $1`, [l.id]);
  } catch (e) {
    await q(`update sale_items set claimed_at = null where id = $1`, [l.id]);
    throw e;
  }
}

async function annoncerVente(saleId: string): Promise<void> {
  const v = await one<{ contact_id: string; funnel_id: string | null; currency: string; montant: number; offres: string[] }>(
    `update sales s set delivered_at = now() where s.id = $1 and s.delivered_at is null and s.paid_at is not null
     returning s.contact_id, s.funnel_id, s.currency,
       (select coalesce(sum(i.amount_cents - i.discount_cents), 0)::int from sale_items i where i.sale_id = s.id and i.role in ('main','bump')) as montant,
       array(select distinct i.offer_id::text from sale_items i where i.sale_id = s.id and i.role in ('main','bump') and i.offer_id is not null) as offres`, [saleId]);
  if (!v) return;
  try {
    await emettre(v.contact_id, 'sale.paid', { sale_id: saleId, funnel_id: v.funnel_id, amount_cents: Number(v.montant), currency: v.currency, offer_ids: v.offres });
  } catch (e) { await q(`update sales set delivered_at = null where id = $1`, [saleId]); throw e; }
}

/** charge.succeeded pour chaque débit réussi d'une vente, une seule fois chacun. */
export async function annoncerDebits(saleId: string): Promise<void> {
  const debits = await q<{ id: string; amount_cents: number; currency: string; kind: string; contact_id: string }>(
    `update charges c set announced_at = now() from sales s
     where c.sale_id = $1 and s.id = c.sale_id and c.announced_at is null and c.status <> 'failed' and c.status <> 'pending'
     returning c.id, c.amount_cents, c.currency, c.kind, s.contact_id`, [saleId]);
  for (const d of debits) {
    try {
      await emettre(d.contact_id, 'charge.succeeded', { charge_id: d.id, sale_id: saleId, amount_cents: d.amount_cents, currency: d.currency, kind: d.kind });
    } catch (e) { await q(`update charges set announced_at = null where id = $1`, [d.id]); throw e; }
  }
}

/**
 * Met en route les paiements à venir : chez Stripe, un abonnement qui commence au prochain paiement ; sinon (Whop, cartes
 * d'essai, ou plus rien à payer), une tâche du studio à la fin de la période. Rejouable.
 */
export async function ouvrirAbonnements(saleId: string): Promise<void> {
  const abos = await q<{ id: string; offer_id: string | null; title: string; amount_cents: number; next_discount_cents: number; currency: string; interval: string; interval_count: number;
    current_period_end: Date; status: string; installments_total: number | null; installments_paid: number; provider: IdFournisseur; customer_ref: string | null; payment_method_ref: string | null }>(
    `select a.id, i.offer_id, i.title, a.amount_cents, a.next_discount_cents, a.currency, a.interval, a.interval_count, a.current_period_end, a.status,
       a.installments_total, a.installments_paid, s.provider, c.customer_ref, c.payment_method_ref
     from subscriptions a join sales s on s.id = a.sale_id join sale_items i on i.id = a.sale_item_id left join checkouts c on c.sale_id = s.id
     where a.sale_id = $1 and a.provider_ref is null and a.status in ('trialing','active')`, [saleId]);
  let echec: unknown = null;
  for (const a of abos) {
    const fin = new Date(a.current_period_end);
    if (a.provider !== 'stripe' || a.amount_cents === 0) { await planifier('ventes.renouveler', { subscription_id: a.id }, fin, `ventes.renouveler:${a.id}:${fin.getTime()}`); continue; }
    try {
      if (a.customer_ref && a.payment_method_ref) await carteParDefaut(a.customer_ref, a.payment_method_ref);
      const ref = await fournisseurVentes(a.provider).ouvrirAbonnement({
        id: a.id, offerId: a.offer_id, titre: a.title, client: a.customer_ref, devise: a.currency, amount_cents: a.amount_cents, next_discount_cents: a.next_discount_cents,
        interval: a.interval, interval_count: a.interval_count, premier: fin, essai: a.status === 'trialing',
        paiementsRestants: a.installments_total === null ? null : a.installments_total - a.installments_paid,
      });
      await q(`update subscriptions set provider_ref = $2, sync_error = null where id = $1 and provider_ref is null`, [a.id, ref]);
      await planifier('ventes.verifier_abonnement', { subscription_id: a.id }, new Date(fin.getTime() + 86400e3), `ventes.verifier_abonnement:${a.id}:${fin.getTime()}`);
    } catch (e) {
      await q(`update subscriptions set sync_error = $2 where id = $1 and provider_ref is null`, [a.id, (e as Error).message.slice(0, 300)]);
      echec = e;
    }
  }
  if (echec) throw echec;
}

/** Un paiement refusé laisse sa trace dans la vente, et l'annonce. */
export async function noterRefus(saleId: string, message: string, d: { montant: number; kind: 'initial' | 'upsell' }): Promise<void> {
  const c = await one<{ id: string; contact_id: string }>(
    `with c as (insert into charges (sale_id, amount_cents, currency, status, failure, kind) select id, $2, currency, 'failed', $3, $4 from sales where id = $1 returning id, sale_id)
     select c.id, s.contact_id from c join sales s on s.id = c.sale_id`, [saleId, d.montant, message.slice(0, 300), d.kind]);
  if (c) await emettre(c.contact_id, 'charge.failed', { charge_id: c.id, sale_id: saleId, failure: message });
}
