// Ce que chaque débit a encaissé, ligne par ligne : le contrat avec l'affiliation et le tableau de bord.
import 'server-only';
import { q } from '../../db';

/**
 * Les lignes d'un débit, avec ce qu'il a réellement encaissé pour chacune : remise déduite, frais de départ compris,
 * 0 pendant un essai gratuit. La somme égale charges.amount_cents, pour un premier paiement (offre principale et bumps),
 * un upsell, un renouvellement ou une échéance. Les remboursements ne la baissent pas (charges.refunded_cents).
 */
export async function lignesDuDebit(chargeId: string): Promise<{ offer_id: string | null; title: string; amount_cents: number }[]> {
  const rows = await q<{ offer_id: string | null; title: string; amount_cents: number }>(
    `select i.offer_id, i.title, ci.amount_cents from charge_items ci join sale_items i on i.id = ci.sale_item_id
     where ci.charge_id = $1 order by i.position, i.created_at`, [chargeId]);
  return rows.map((r) => ({ ...r, amount_cents: Number(r.amount_cents) }));
}
