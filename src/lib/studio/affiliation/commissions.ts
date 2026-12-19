// Les commissions : une par débit encaissé, baissée au remboursement, payée par versement.
import 'server-only';
import { q, one, tx } from '../../db';
import { lignesDuDebit } from '../ventes/lignes';
import { dateCourte } from '../../format';
import { calculerCommission, lireCommission, lireProgramme } from './programme';

// Rejouable : une seule commission par débit (commissions.charge_id est unique).
export async function creerCommission(chargeId: string): Promise<string | null> {
  const p = await lireProgramme();
  if (!p.actif) return null;
  const c = await one<{ sale_id: string; kind: 'initial' | 'upsell' | 'renewal' | 'installment'; currency: string; status: string; at: string; affiliate_id: string | null; contact_id: string; affilie_contact: string | null; statut: string | null; amount_cents: number; refunded_cents: number }>(
    `select c.sale_id, c.kind, c.currency, c.status, c.at, c.amount_cents, case when c.dispute_status = 'lost' then c.amount_cents else c.refunded_cents end as refunded_cents, s.affiliate_id, s.contact_id, a.contact_id as affilie_contact, a.status as statut
     from charges c join sales s on s.id = c.sale_id left join affiliates a on a.id = s.affiliate_id where c.id = $1`, [chargeId]);
  // Pas de commission sur ses propres achats, ni pour un affilié bloqué.
  if (!c?.affiliate_id || c.statut !== 'active' || c.affilie_contact === c.contact_id || c.status === 'failed' || c.status === 'pending') return null;
  const lignes = await lignesDuDebit(chargeId);
  const offres = [...new Set(lignes.map((l) => l.offer_id).filter((x): x is string => Boolean(x)))];
  const regles = new Map((await q<{ id: string; commission: unknown }>(`select id, commission from offers where id = any($1::uuid[])`, [offres])).map((o) => [o.id, lireCommission(o.commission)]));
  const montant = calculerCommission(lignes.map((l) => ({ amount_cents: Number(l.amount_cents), regle: l.offer_id ? regles.get(l.offer_id) ?? null : null })), p.commission, c.kind);
  if (montant <= 0) return null;
  const r = await one<{ id: string }>(
    `insert into commissions (affiliate_id, sale_id, charge_id, amount_cents, original_cents, currency, available_at)
     values ($1,$2,$3,$4,$4,$5, $6::timestamptz + make_interval(days => $7)) on conflict (charge_id) do nothing returning id`,
    [c.affiliate_id, c.sale_id, chargeId, montant, c.currency, new Date(c.at).toISOString(), p.jours_attente]);
  // Le remboursement est passé avant (événements dans le désordre).
  if (Number(c.refunded_cents) > 0) await ajusterCommission(chargeId);
  return r?.id ?? null;
}

// Ramène la commission à la part du débit qui reste encaissée (un litige perdu compte comme un remboursement). Déjà versée : une ligne négative rattrape la différence
// sur le prochain versement. Rejouable : on calcule toujours depuis le cumul remboursé.
export async function ajusterCommission(chargeId: string): Promise<void> {
  await tx(async (t) => {
    const [c] = await t<{ id: string; affiliate_id: string; sale_id: string; original_cents: number; amount_cents: number; currency: string; status: string; encaisse: number; rembourse: number }>(
      `select k.id, k.affiliate_id, k.sale_id, coalesce(k.original_cents, k.amount_cents) as original_cents, k.amount_cents, k.currency, k.status,
         c.amount_cents as encaisse, case when c.dispute_status = 'lost' then c.amount_cents else c.refunded_cents end as rembourse
       from commissions k join charges c on c.id = k.charge_id where k.charge_id = $1 for update of k`, [chargeId]);
    if (!c || Number(c.encaisse) <= 0) return;
    const reste = Math.round(Number(c.original_cents) * Math.max(0, 1 - Number(c.rembourse) / Number(c.encaisse)));
    if (c.status === 'paid') {
      const [{ deja }] = await t<{ deja: number }>(`select coalesce(sum(amount_cents), 0)::int as deja from commissions where adjusts = $1`, [c.id]);
      const ecart = reste - Number(c.amount_cents) - Number(deja);
      if (ecart < 0) await t(`insert into commissions (affiliate_id, sale_id, amount_cents, original_cents, currency, available_at, adjusts) values ($1,$2,$3,$3,$4, now(), $5)`, [c.affiliate_id, c.sale_id, ecart, c.currency, c.id]);
    } else if (reste === 0) await t(`update commissions set amount_cents = 0, status = 'canceled' where id = $1`, [c.id]);
    else if (c.status !== 'canceled') await t(`update commissions set amount_cents = $2 where id = $1`, [c.id, reste]);
  });
}

export interface Du { affiliate_id: string; contact_id: string; nom: string | null; email: string | null; payout_email: string | null; currency: string; du: number; nombre: number }

// Ce qui est dû aujourd'hui, par affilié et par devise : délai passé, ni payé ni annulé, corrections comprises.
export async function dus(affiliateId?: string): Promise<Du[]> {
  const rows = await q<Du>(
    `select k.affiliate_id, a.contact_id, nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), '') as nom, c.email, a.payout_email, k.currency,
       sum(k.amount_cents)::int as du, count(*)::int as nombre
     from commissions k join affiliates a on a.id = k.affiliate_id join contacts c on c.id = a.contact_id
     where k.status in ('pending','approved') and k.available_at <= now() and ($1::uuid is null or k.affiliate_id = $1)
     group by 1,2,3,4,5,6 having sum(k.amount_cents) > 0 order by du desc`, [affiliateId ?? null]);
  return rows.map((r) => ({ ...r, du: Number(r.du), nombre: Number(r.nombre) }));
}

// Note un versement fait hors de l'outil (PayPal, virement) : `attendu` évite de marquer payée une commission arrivée
// entre l'affichage et le clic.
export async function verser(affiliateId: string, devise: string, attendu: number, note: string | null): Promise<'ok' | 'change'> {
  return tx(async (t) => {
    const lignes = await t<{ id: string; amount_cents: number }>(
      `select id, amount_cents from commissions where affiliate_id = $1 and currency = $2 and status in ('pending','approved') and available_at <= now() for update`, [affiliateId, devise]);
    const total = lignes.reduce((s, l) => s + Number(l.amount_cents), 0);
    if (total <= 0 || total !== attendu) return 'change' as const;
    const [v] = await t<{ id: string }>(`insert into affiliate_payouts (affiliate_id, amount_cents, currency, note) values ($1,$2,$3,$4) returning id`, [affiliateId, total, devise, note]);
    await t(`update commissions set status = 'paid', paid_at = now(), payout_id = $2 where id = any($1::uuid[])`, [lignes.map((l) => l.id), v.id]);
    return 'ok' as const;
  });
}

/** L'état d'une commission en clair, avec le ton de sa pastille. */
export function etatCommission(c: { status: string; available_at: string }): [string, string] {
  if (c.status === 'paid') return ['Paid', 'vert'];
  if (c.status === 'canceled') return ['Canceled', 'rouge'];
  return new Date(c.available_at) <= new Date() ? ['Ready to pay', 'violet'] : [`Pays after ${dateCourte(c.available_at)}`, ''];
}
