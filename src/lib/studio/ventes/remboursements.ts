// Les remboursements et les litiges. Un remboursement se répartit sur les lignes de la vente : une ligne remboursée en
// entier ferme son accès (celui qu'un autre achat donne reste) et arrête son abonnement.
//
// charges.refunded_cents et charge_items.refunded_cents portent le cumul ; charge.refunded porte le montant de chaque
// remboursement, une seule fois, qu'il vienne du studio, du tableau de bord du prestataire ou d'un litige perdu.
import 'server-only';
import { q, one, tx } from '../../db';
import { emettre } from '../evenements';
import { planifier } from '../taches';
import { majAcces } from './acces';
import { arreterAbonnementDe } from './abonnements';
import { fournisseurVentes } from './fournisseurs';
import { ErreurVente, NOMS, type IdFournisseur } from './fournisseurs/types';
import { estUuid, type Requete } from './lecture';

export interface Part { sale_item_id: string; amount_cents: number }

interface PartDebit { sale_item_id: string; reste: number }
// Ce qui reste à rembourser sur chaque ligne d'un débit, remboursements en cours déduits.
async function restes(t: Requete, chargeId: string): Promise<PartDebit[]> {
  const lignes = await t<{ sale_item_id: string; reste: number }>(
    `select ci.sale_item_id, ci.amount_cents - ci.refunded_cents as reste from charge_items ci join sale_items i on i.id = ci.sale_item_id where ci.charge_id = $1 order by i.position, i.created_at`, [chargeId]);
  const encours = await t<{ lines: Part[] }>(`select lines from refunds where charge_id = $1 and status = 'pending'`, [chargeId]);
  return lignes.map((l) => ({ sale_item_id: l.sale_item_id, reste: Number(l.reste) - encours.flatMap((e) => e.lines).filter((p) => p.sale_item_id === l.sale_item_id).reduce((s, p) => s + p.amount_cents, 0) }));
}

// Un remboursement fait hors du studio ne dit pas quelles lignes il vise : la ligne dont il est le montant exact, sinon
// au prorata de ce qui reste, au centime près.
export function repartir(restants: PartDebit[], total: number): Part[] {
  const utiles = restants.filter((r) => r.reste > 0);
  const somme = utiles.reduce((s, r) => s + r.reste, 0);
  const montant = Math.min(total, somme);
  if (montant <= 0) return [];
  const exactes = utiles.filter((r) => r.reste === montant);
  if (exactes.length === 1) return [{ sale_item_id: exactes[0].sale_item_id, amount_cents: montant }];
  const parts = utiles.map((r) => ({ sale_item_id: r.sale_item_id, reste: r.reste, amount_cents: Math.floor((r.reste * montant) / somme) }));
  let manque = montant - parts.reduce((s, p) => s + p.amount_cents, 0);
  for (const p of parts) { const plus = Math.min(manque, p.reste - p.amount_cents); p.amount_cents += plus; manque -= plus; }
  return parts.filter((p) => p.amount_cents > 0).map(({ sale_item_id, amount_cents }) => ({ sale_item_id, amount_cents }));
}

/** Rembourse tout ou partie d'un débit, ligne par ligne. */
export async function rembourser(chargeId: string, parts: Part[], motif: string | null, par: string | null): Promise<void> {
  if (!estUuid(chargeId)) throw new ErreurVente('Unknown payment.');
  const r = await tx(async (t: Requete) => {
    const [c] = await t<{ id: string; provider_ref: string | null; status: string; provider: IdFournisseur; litige: string | null }>(
      `select c.id, c.provider_ref, c.status, s.provider, c.dispute_status as litige from charges c join sales s on s.id = c.sale_id where c.id = $1 for update of c`, [chargeId]);
    if (!c || !c.provider_ref || !['succeeded', 'partially_refunded'].includes(c.status)) throw new ErreurVente('This payment can’t be refunded.');
    if (c.litige === 'open') throw new ErreurVente(`This payment is disputed. Answer the dispute in your ${NOMS[c.provider]} dashboard first.`);
    const dispo = new Map((await restes(t, chargeId)).map((x) => [x.sale_item_id, x.reste]));
    const voulues = parts.filter((p) => p.amount_cents > 0);
    if (voulues.length === 0) throw new ErreurVente('Enter an amount to refund.');
    for (const p of voulues) if (!Number.isInteger(p.amount_cents) || p.amount_cents > (dispo.get(p.sale_item_id) ?? 0)) throw new ErreurVente('This is more than what’s left to refund.');
    const total = voulues.reduce((s, p) => s + p.amount_cents, 0);
    const [x] = await t<{ id: string }>(`insert into refunds (charge_id, amount_cents, lines, reason, created_by) values ($1,$2,$3::text::jsonb,$4,$5) returning id`, [chargeId, total, JSON.stringify(voulues), motif, par]);
    return { id: x.id, provider: c.provider };
  });
  try {
    await executerRemboursement(r.id);
  } catch (e) {
    if (e instanceof ErreurVente) { await q(`update refunds set status = 'failed' where id = $1 and status = 'pending'`, [r.id]); throw e; }
    console.error('[ventes]', (e as Error).message);
    await planifier('ventes.reprendre_remboursement', { refund_id: r.id }, new Date(Date.now() + 60_000), `ventes.reprendre_remboursement:${r.id}`);
    throw new ErreurVente(`${NOMS[r.provider]} didn’t answer. The refund will be tried again in a minute.`);
  }
}

/** Demande le remboursement au prestataire et l'applique. Rejouable : la clé d'idempotence est celle du remboursement. */
export async function executerRemboursement(id: string): Promise<void> {
  const r = await one<{ id: string; amount_cents: number; status: string; provider_ref: string | null; provider: IdFournisseur; debit: string }>(
    `select r.id, r.amount_cents, r.status, r.provider_ref, s.provider, c.provider_ref as debit from refunds r join charges c on c.id = r.charge_id join sales s on s.id = c.sale_id where r.id = $1`, [id]);
  if (!r || r.status !== 'pending') return;
  const fait = await fournisseurVentes(r.provider).rembourser({ reference: r.debit, montant_cents: r.amount_cents, remboursementId: r.id });
  await appliquer(r.id, fait.reference);
}

// Le remboursement a eu lieu : les cumuls, l'état des lignes et de la vente, puis l'accès et les abonnements.
async function appliquer(refundId: string, reference: string): Promise<void> {
  const fait = await tx(async (t: Requete) => {
    const [r] = await t<{ id: string; charge_id: string; amount_cents: number; lines: Part[]; status: string }>(`select id, charge_id, amount_cents, lines, status from refunds where id = $1 for update`, [refundId]);
    if (!r || r.status === 'succeeded') return null;
    const [v] = await t<{ id: string; contact_id: string; currency: string }>(
      `select s.id, s.contact_id, c.currency from charges c join sales s on s.id = c.sale_id where c.id = $1 for update of s, c`, [r.charge_id]);
    await t(`update refunds set status = 'succeeded', provider_ref = $2, at = now() where id = $1`, [r.id, reference]);
    for (const p of r.lines) {
      await t(`update charge_items set refunded_cents = refunded_cents + $3 where charge_id = $1 and sale_item_id = $2`, [r.charge_id, p.sale_item_id, p.amount_cents]);
      await t(`update sale_items set refunded_cents = refunded_cents + $2 where id = $1`, [p.sale_item_id, p.amount_cents]);
    }
    await t(`update charges set refunded_cents = refunded_cents + $2, status = case when refunded_cents + $2 >= amount_cents then 'refunded' else 'partially_refunded' end where id = $1`, [r.charge_id, r.amount_cents]);
    // Une ligne est remboursée en entier quand tout ce qu'elle a encaissé, échéances comprises, est rendu.
    const closes = await t<{ id: string }>(
      `update sale_items i set status = 'refunded' where i.sale_id = $1 and i.status = 'paid'
         and (select coalesce(sum(ci.amount_cents), 0) > 0 and sum(ci.amount_cents) <= sum(ci.refunded_cents) from charge_items ci where ci.sale_item_id = i.id) returning i.id`, [v.id]);
    await t(`update sales set status = case when (select sum(amount_cents) <= sum(refunded_cents) from charges where sale_id = $1 and status not in ('failed','pending')) then 'refunded' else 'partially_refunded' end where id = $1`, [v.id]);
    return { vente: v, debit: r.charge_id, montant: r.amount_cents, closes: closes.map((c) => c.id) };
  });
  if (!fait) return;
  await emettre(fait.vente.contact_id, 'charge.refunded', { charge_id: fait.debit, sale_id: fait.vente.id, amount_cents: fait.montant, currency: fait.vente.currency });
  for (const l of fait.closes) {
    await majAcces(l);
    await arreterAbonnementDe(l);
  }
}

// Écrit et applique un remboursement décidé ailleurs (chez le prestataire, ou par un litige perdu). Une seule fois par référence.
async function noterExterne(chargeId: string, reference: string, montant: number, motif: string): Promise<void> {
  const id = await tx(async (t: Requete) => {
    await t(`select id from charges where id = $1 for update`, [chargeId]);
    if ((await t(`select 1 from refunds where provider_ref = $1`, [reference])).length) return null;
    const parts = repartir(await restes(t, chargeId), montant);
    const total = parts.reduce((s, p) => s + p.amount_cents, 0);
    if (total === 0) return null;
    const [r] = await t<{ id: string }>(`insert into refunds (charge_id, amount_cents, lines, reason) values ($1,$2,$3::text::jsonb,$4) returning id`, [chargeId, total, JSON.stringify(parts), motif]);
    return r.id;
  });
  if (id) await appliquer(id, reference);
}

const debitDe = (reference: string) => one<{ id: string; provider: IdFournisseur }>(`select c.id, s.provider from charges c join sales s on s.id = c.sale_id where c.provider_ref = $1`, [reference]);

/** Relit les remboursements d'un débit chez le prestataire et applique ceux que le studio ne connaît pas. */
export async function synchroniserRemboursements(debit: string): Promise<boolean> {
  const c = await debitDe(debit);
  if (!c) return false;
  for (const r of (await fournisseurVentes(c.provider).remboursements?.(debit)) ?? []) {
    // Demandé par le studio, dont la réponse n'est pas encore écrite.
    if (estUuid(r.notre) && (await one(`select 1 from refunds where id = $1 and charge_id = $2`, [r.notre, c.id]))) await appliquer(r.notre, r.reference);
    else await noterExterne(c.id, r.reference, r.montant_cents, `Refunded in ${NOMS[c.provider]}`);
  }
  return true;
}

/**
 * Relit un litige chez le prestataire : ouvert, l'accès se ferme ; gagné, il revient ; perdu, il compte comme un
 * remboursement, et l'abonnement s'arrête, même quand d'autres échéances restent payées : l'accès ne reviendra plus.
 */
export async function synchroniserLitige(id: string, provider: IdFournisseur): Promise<boolean> {
  const d = await fournisseurVentes(provider).litige?.(id);
  const c = d?.debit ? await debitDe(d.debit) : null;
  if (!d || !c) return false;
  // Une simple demande d'information de la banque ne retire rien.
  if (d.etat === 'question') return true;
  await q(`update charges set dispute_status = $2, disputed_at = coalesce(disputed_at, now()) where id = $1`, [c.id, d.etat]);
  if (d.etat === 'lost') await noterExterne(c.id, d.reference, d.montant_cents, 'Dispute lost');
  for (const l of await q<{ sale_item_id: string }>(`select sale_item_id from charge_items where charge_id = $1`, [c.id])) {
    await majAcces(l.sale_item_id);
    if (d.etat === 'lost') await arreterAbonnementDe(l.sale_item_id);
  }
  return true;
}
