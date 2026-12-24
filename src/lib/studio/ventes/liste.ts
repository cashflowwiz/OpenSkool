// Les ventes et les abonnements, côté administration : listes filtrées, export, fiche d'une commande.
import 'server-only';
import { q, one } from '../../db';
import type { Abonnement } from './abonnements';
import type { Suite } from './calcul';
import type { Dons } from './acces';
import { estUuid } from './lecture';
import { ventesComptees } from './reglages';

export interface FiltreVentes { texte?: string; etat?: string; offre?: string; du?: string; au?: string }
export interface VenteListee {
  id: string; number: string; at: string; status: string; test: boolean; currency: string; contact_id: string; nom: string | null; email: string; offres: string;
  encaisse: number; rembourse: number; tunnel: string | null; coupon: string | null; affilie: string | null;
}
export const ETATS: [string, string][] = [['', 'All orders'], ['paid', 'Paid'], ['partially_refunded', 'Partly refunded'], ['refunded', 'Refunded'], ['test', 'Test orders']];
export const PAR_PAGE = 50;

// Une personne effacée se cherche sous le nom que les écrans lui donnent.
const EFFACEE = `case when k.deleted_at is not null then 'Deleted contact' end`;

// Les conditions d'une liste, en paramètres numérotés. Une vente jamais payée n'est pas une commande.
function conditions(f: FiltreVentes, fuseau: string): { sql: string; params: unknown[] } {
  const params: unknown[] = [], c = [`s.paid_at is not null`];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (f.etat === 'test') c.push('s.test'); else c.push(ventesComptees());
  if (['paid', 'partially_refunded', 'refunded'].includes(f.etat ?? '')) c.push(`s.status = ${p(f.etat)}`);
  if (estUuid(f.offre)) c.push(`exists (select 1 from sale_items i where i.sale_id = s.id and i.offer_id = ${p(f.offre)} and i.status in ('paid','refunded'))`);
  const jour = /^\d{4}-\d{2}-\d{2}$/;
  if (f.du && jour.test(f.du)) c.push(`s.paid_at >= (${p(f.du)}::text)::date::timestamp at time zone ${p(fuseau)}`);
  if (f.au && jour.test(f.au)) c.push(`s.paid_at < ((${p(f.au)}::text)::date + 1)::timestamp at time zone ${p(fuseau)}`);
  const t = f.texte?.trim().slice(0, 100);
  // « #1042 » vise ce numéro de commande, et rien d'autre.
  if (t?.startsWith('#')) c.push(`s.number::text = ${p(t.slice(1).trim())}`);
  else if (t) {
    const motif = p(`%${t.replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
    c.push(`(k.email ilike ${motif} or coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'') ilike ${motif} or ${EFFACEE} ilike ${motif} or s.number::text = ${p(t)})`);
  }
  return { sql: c.join(' and '), params };
}

const COLONNES = `s.id, s.number, s.paid_at as at, s.status, s.test, s.currency, s.contact_id, k.email,
  nullif(trim(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'')), '') as nom,
  (select string_agg(i.title, ', ' order by i.position) from sale_items i where i.sale_id = s.id and i.status in ('paid','refunded')) as offres,
  (select coalesce(sum(c.amount_cents), 0)::int from charges c where c.sale_id = s.id and c.status not in ('failed','pending')) as encaisse,
  (select coalesce(sum(c.refunded_cents), 0)::int from charges c where c.sale_id = s.id) as rembourse,
  f.name as tunnel, p.code as coupon, a.code as affilie`;
const TABLES = `sales s join contacts k on k.id = s.contact_id left join funnels f on f.id = s.funnel_id left join coupons p on p.id = s.coupon_id left join affiliates a on a.id = s.affiliate_id`;

export async function chercherVentes(f: FiltreVentes, fuseau: string, page: number, parPage = PAR_PAGE): Promise<VenteListee[]> {
  const { sql, params } = conditions(f, fuseau);
  return q<VenteListee>(`select ${COLONNES} from ${TABLES} where ${sql} order by s.paid_at desc, s.number desc limit ${parPage} offset ${Math.max(0, page - 1) * parPage}`, params);
}

export async function resumeVentes(f: FiltreVentes, fuseau: string): Promise<{ n: number; net: { currency: string; cents: number }[] }> {
  const { sql, params } = conditions(f, fuseau);
  const [n, net] = await Promise.all([
    one<{ n: number }>(`select count(*)::int as n from ${TABLES} where ${sql}`, params),
    q<{ currency: string; cents: number }>(`select c.currency, sum(c.amount_cents - c.refunded_cents)::int as cents from ${TABLES} join charges c on c.sale_id = s.id and c.status not in ('failed','pending') where ${sql} group by 1 order by 2 desc`, params),
  ]);
  return { n: Number(n!.n), net: net.map((x) => ({ currency: x.currency, cents: Number(x.cents) })) };
}

// ── Abonnements ─────────────────────────────────────────────────────────────────────────────────────────────
export interface AbonnementListe {
  id: string; sale_id: string; sale_item_id: string; number: string; contact_id: string; nom: string | null; email: string; titre: string; status: string; amount_cents: number; currency: string; interval: string;
  interval_count: number; installments_total: number | null; installments_paid: number; current_period_end: string | null; next_retry_at: string | null; cancel_at: string | null; canceled_at: string | null; sync_error: string | null; test: boolean;
}
export const ETATS_ABO: [string, string][] = [['', 'All'], ['active', 'Active'], ['trialing', 'Trial'], ['past_due', 'Payment failed'], ['ended', 'Ended']];
export async function chercherAbonnements(o: { etat?: string; texte?: string; vente?: string }): Promise<AbonnementListe[]> {
  const params: unknown[] = [], c = [o.vente ? 'true' : ventesComptees()];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (o.vente) c.push(`a.sale_id = ${p(o.vente)}`);
  if (o.etat === 'ended') c.push(`a.status in ('canceled','completed')`);
  else if (o.etat === 'active') c.push(`a.status in ('active','canceling')`);
  else if (o.etat === 'trialing' || o.etat === 'past_due') c.push(`a.status = ${p(o.etat)}`);
  const t = o.texte?.trim().slice(0, 100);
  if (t) { const m = p(`%${t.replace(/[\\%_]/g, (x) => `\\${x}`)}%`); c.push(`(k.email ilike ${m} or i.title ilike ${m} or coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'') ilike ${m} or ${EFFACEE} ilike ${m})`); }
  return q<AbonnementListe>(
    `select a.id, a.sale_id, a.sale_item_id, s.number, a.contact_id, nullif(trim(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'')), '') as nom, k.email, i.title as titre, a.status, a.amount_cents, a.currency, a.interval,
       a.interval_count, a.installments_total, a.installments_paid, a.current_period_end, a.next_retry_at, a.cancel_at, a.canceled_at, a.sync_error, s.test
     from subscriptions a join sales s on s.id = a.sale_id join contacts k on k.id = a.contact_id join sale_items i on i.id = a.sale_item_id
     where ${c.join(' and ')} order by a.status = 'past_due' desc, a.created_at desc limit 300`, params);
}
export type { Abonnement };

// ── La fiche d'une commande ─────────────────────────────────────────────────────────────────────────────────
export interface Fiche {
  id: string; number: string; status: string; test: boolean; currency: string; paid_at: string; contact_id: string; nom: string | null; email: string; tunnel_id: string | null; tunnel: string | null;
  coupon: string | null; affilie: string | null; provider: string; receipt_sent_at: string | null; shipping: Record<string, string> | null;
}
export interface LigneFiche { id: string; role: string; status: string; title: string; offer_id: string | null; amount_cents: number; discount_cents: number; plan: Suite | null; access_active: boolean; revoked_at: string | null; grants: Dons; created_at: string }
export interface DebitFiche { id: string; kind: string; status: string; amount_cents: number; refunded_cents: number; failure: string | null; at: string; dispute_status: string | null; provider_ref: string | null; lignes: { id: string; title: string; amount_cents: number; reste: number }[]; remboursements: { id: string; amount_cents: number; at: string; reason: string | null; status: string }[] }

export async function lireFiche(id: string): Promise<Fiche | null> {
  if (!estUuid(id)) return null;
  return one<Fiche>(
    `select s.id, s.number, s.status, s.test, s.currency, s.paid_at, s.contact_id, nullif(trim(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'')), '') as nom, k.email, f.id as tunnel_id, f.name as tunnel,
       p.code as coupon, a.code as affilie, s.provider, s.receipt_sent_at, s.shipping
     from ${TABLES} where s.id = $1 and s.paid_at is not null`, [id]);
}
export const lignesDeFiche = (id: string): Promise<LigneFiche[]> =>
  q<LigneFiche>(`select id, role, status, title, offer_id, amount_cents, discount_cents, plan, access_active, revoked_at, grants, created_at from sale_items where sale_id = $1 and status in ('paid','refunded') order by position, created_at`, [id]);

export async function debitsDeFiche(id: string): Promise<DebitFiche[]> {
  const [debits, lignes, remb] = await Promise.all([
    q<Omit<DebitFiche, 'lignes' | 'remboursements'>>(`select id, kind, status, amount_cents, refunded_cents, failure, at, dispute_status, provider_ref from charges where sale_id = $1 order by at desc`, [id]),
    q<{ charge_id: string; id: string; title: string; amount_cents: number; reste: number }>(
      `select ci.charge_id, i.id, i.title, ci.amount_cents, ci.amount_cents - ci.refunded_cents as reste from charge_items ci join sale_items i on i.id = ci.sale_item_id where i.sale_id = $1 order by i.position`, [id]),
    q<{ charge_id: string; id: string; amount_cents: number; at: string; reason: string | null; status: string }>(
      `select r.charge_id, r.id, r.amount_cents, r.at, r.reason, r.status from refunds r join charges c on c.id = r.charge_id where c.sale_id = $1 and r.status <> 'failed' order by r.at`, [id]),
  ]);
  return debits.map((d) => ({ ...d, lignes: lignes.filter((l) => l.charge_id === d.id), remboursements: remb.filter((r) => r.charge_id === d.id) }));
}

/** Ce que les dons d'une commande nomment : titres des cours, noms des tags et des séquences. */
export async function nomsDesDons(lignes: LigneFiche[]): Promise<Map<string, string>> {
  const ids = JSON.stringify([...new Set(lignes.flatMap((l) => [...(l.grants.courses ?? []), ...(l.grants.tags ?? []), ...(l.grants.sequences ?? [])]))]);
  const r = await q<{ id: string; nom: string }>(
    `with x as (select jsonb_array_elements_text($1::text::jsonb) as id)
     select id::text, title as nom from products where id::text in (select id from x) union all select id::text, name from tags where id::text in (select id from x)
     union all select id::text, name from sequences where id::text in (select id from x)`, [ids]);
  return new Map(r.map((x) => [x.id, x.nom]));
}
