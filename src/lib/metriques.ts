// Les chiffres du panel admin, calculés sur les commandes et paiements reçus des moyens de paiement.
// Montants hors taxes. Les accès offerts (access_granted_at) ne comptent jamais comme revenu.
//
// - MRR : les abonnements mensuels payants en cours (active, et canceling jusqu'à la fin de la période payée),
//   ramenés au mois (toutes les deux semaines compris). Un essai gratuit sans aucun paiement réussi n'y entre pas.
// - ARR : les abonnements annuels en cours (trimestre et semestre ramenés à l'année) + MRR × 12 (un abonnement
//   annuel compte dans l'ARR, pas dans le MRR).
// - Revenu par abonné : ARR ÷ abonnés actifs, par an.
// - Revenu encaissé : paiements réussis, moins les remboursements.
// - Churn : un abonné dont plus aucun abonnement ne donne accès ; la date est celle de la fin.
import 'server-only';
import { q, num } from './db';
import { fuseau, deviseParDefaut } from './config';

export const PAR_MOIS: Record<string, number> = { month: 1, biweekly: 26 / 12, trimester: 1 / 3, semester: 1 / 6, year: 1 / 12 };

const ABONNEMENT_PAYANT = `o.mode = 'subscription' and o.access_granted_at is null and o.deleted_at is null
  and exists (select 1 from payments p where p.order_uuid = o.uuid and p.status in ('succeeded','refunded'))`;
const EN_COURS = `o.subscription_status in ('active','canceling')`;

// Ce qu'un abonnement apporte au MRR (rythmes au mois ou plus court) et ce qu'il apporte en direct à l'ARR (rythmes plus longs).
const CAS_MENSUEL = `(coalesce(o.amount_excl_tax,0) * case o.interval when 'month' then 1 when 'biweekly' then 26.0/12
  when 'trimester' then 0 when 'semester' then 0 when 'year' then 0 else 1 end)`;
const CAS_ANNUEL = `(coalesce(o.amount_excl_tax,0) * case o.interval when 'year' then 1 when 'semester' then 2
  when 'trimester' then 4 else 0 end)`;
const CAS_PAR_AN = `(${CAS_ANNUEL} + ${CAS_MENSUEL} * 12)`;

export interface Chiffres {
  devise: string;
  mrr: number; arr: number; arrPartant: number; enRetard: number;
  abonnesActifs: number; clientsActifs: number; clientsPayants: number;
  revenuTotal: number; revenu30j: number; arpu: number; revenuParClient: number;
  departs30j: number; tauxDepart30j: number;
}

export async function chiffres(): Promise<Chiffres> {
  const [dev] = await q<{ currency: string }>(
    `select currency from orders where currency is not null group by currency order by count(*) desc limit 1`);
  const devise = dev?.currency ?? deviseParDefaut();

  const [m] = await q<{ mrr: string; annuel: string; partant: string; abonnes: number }>(
    `select coalesce(sum(${CAS_MENSUEL}),0) as mrr, coalesce(sum(${CAS_ANNUEL}),0) as annuel,
       coalesce(sum(${CAS_PAR_AN}) filter (where o.subscription_status = 'canceling'),0) as partant,
       count(distinct o.user_id)::int as abonnes
     from orders o where ${ABONNEMENT_PAYANT} and ${EN_COURS} and coalesce(o.currency,$1) = $1`, [devise]);

  const [retard] = await q<{ n: number }>(
    `select count(distinct o.user_id)::int as n from orders o where ${ABONNEMENT_PAYANT} and o.subscription_status = 'past_due'`);

  const [actifs] = await q<{ n: number }>(
    `select count(distinct o.user_id)::int as n from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
     where o.deleted_at is null`);

  const [rev] = await q<{ total: string; j30: string; payants: number }>(
    `select coalesce(sum(p.amount_excl_tax - coalesce(p.refunded_amount_excl_tax,0)),0) as total,
       coalesce(sum(p.amount_excl_tax - coalesce(p.refunded_amount_excl_tax,0)) filter (where p.paid_at > now() - interval '30 days'),0) as j30,
       count(distinct o.user_id)::int as payants
     from payments p join orders o on o.uuid = p.order_uuid
     where p.status in ('succeeded','refunded') and o.access_granted_at is null and coalesce(p.currency,$1) = $1`, [devise]);

  // Churn sur 30 jours : abonnés dont un abonnement payant a pris fin et qui n'en ont plus aucun en cours.
  const [dep] = await q<{ n: number }>(
    `select count(distinct o.user_id)::int as n from orders o
     where ${ABONNEMENT_PAYANT} and o.ended_at > now() - interval '30 days'
       and not exists (select 1 from orders o2 where o2.user_id = o.user_id and o2.mode = 'subscription'
         and o2.subscription_status in ('active','canceling','past_due') and o2.deleted_at is null)`);



  const mrr = num(m.mrr);
  const arr = num(m.annuel) + mrr * 12;
  const abonnesActifs = Number(m.abonnes);
  const departs30j = Number(dep.n);
  const clientsPayants = Number(rev.payants);
  return {
    devise,
    mrr, arr, arrPartant: num(m.partant), enRetard: Number(retard.n),
    abonnesActifs, clientsActifs: Number(actifs.n), clientsPayants,
    revenuTotal: num(rev.total), revenu30j: num(rev.j30),
    arpu: abonnesActifs ? arr / abonnesActifs : 0,
    revenuParClient: clientsPayants ? num(rev.total) / clientsPayants : 0,
    departs30j, tauxDepart30j: abonnesActifs + departs30j ? departs30j / (abonnesActifs + departs30j) : 0,
  };
}

export interface Abonne {
  id: string; email: string; name: string | null; created_at: Date; last_seen_at: Date | null;
  produits: string | null; statut: 'actif' | 'resilie' | 'retard' | 'parti' | 'client';
  arr: number; total: number; depuis: Date | null; fin: Date | null; progression: number;
  sessions: number; premiere: Date | null; derniere: Date | null; ips: number;
}

export async function abonnes(filtre: 'tous' | 'actifs' | 'partis', recherche: string): Promise<Abonne[]> {
  const rows = await q<Record<string, unknown>>(
    `select u.id, u.email, u.name, u.created_at, u.last_seen_at,
       (select string_agg(distinct coalesce(g.titre, p.title, i.title), ', ') from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
          left join acces_global g on g.product_uuid = i.product_uuid
          left join products p on p.payment_ref = i.product_uuid or 'formation:' || p.id::text = i.product_uuid
          where o.user_id = u.id) as produits,
       (select coalesce(sum(${CAS_PAR_AN}),0) from orders o where o.user_id = u.id and ${ABONNEMENT_PAYANT} and ${EN_COURS}) as arr,
       (select coalesce(sum(p.amount_excl_tax - coalesce(p.refunded_amount_excl_tax,0)),0) from payments p join orders o on o.uuid = p.order_uuid
          where o.user_id = u.id and p.status in ('succeeded','refunded') and o.access_granted_at is null) as total,
       (select min(o.first_paid_at) from orders o where o.user_id = u.id) as depuis,
       (select max(o.ended_at) from orders o where o.user_id = u.id) as fin,
       exists (select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable where o.user_id = u.id and o.deleted_at is null) as a_acces,
       exists (select 1 from orders o where o.user_id = u.id and o.mode = 'subscription' and o.subscription_status in ('active','canceling') and o.deleted_at is null) as abonne,
       exists (select 1 from orders o where o.user_id = u.id and o.subscription_status = 'canceling') as resilie,
       exists (select 1 from orders o where o.user_id = u.id and o.subscription_status = 'past_due') as retard,
       (select count(*)::int from progress g where g.user_id = u.id) as faites,
       (select count(*)::int from visites v where v.user_id = u.id) as sessions,
       (select min(v.debut) from visites v where v.user_id = u.id) as premiere,
       (select max(v.fin) from visites v where v.user_id = u.id) as derniere,
       (select count(*)::int from user_ips i where i.user_id = u.id) as ips
     from users u
     where ($1 = '' or u.email like '%' || $1 || '%' or lower(coalesce(u.name,'')) like '%' || $1 || '%')
       and exists (select 1 from orders o where o.user_id = u.id)
     order by u.created_at desc limit 500`,
    [recherche.trim().toLowerCase().replace(/[%_\\]/g, '')],
  );
  const liste: Abonne[] = rows.map((r) => {
    const statut: Abonne['statut'] = r.retard ? 'retard' : r.resilie ? 'resilie' : r.abonne ? 'actif' : r.a_acces ? 'client' : 'parti';
    return {
      id: r.id as string, email: r.email as string, name: r.name as string | null, created_at: r.created_at as Date,
      last_seen_at: r.last_seen_at as Date | null, produits: r.produits as string | null, statut,
      arr: num(r.arr), total: num(r.total), depuis: r.depuis as Date | null, fin: r.fin as Date | null, progression: Number(r.faites),
      sessions: Number(r.sessions), premiere: r.premiere as Date | null, derniere: (r.derniere ?? r.last_seen_at) as Date | null, ips: Number(r.ips),
    };
  });
  if (filtre === 'actifs') return liste.filter((a) => a.statut !== 'parti');
  if (filtre === 'partis') return liste.filter((a) => a.statut === 'parti');
  return liste;
}

// Les revenus encaissés hors taxes, par jour (30 derniers), par semaine (12 dernières, du lundi) ou par mois (12 derniers),
// dans le fuseau de TIMEZONE (par jour, par semaine et par mois).
export type Periode = 'jour' | 'semaine' | 'mois';
const UNITE: Record<Periode, [string, number]> = { jour: ['day', 30], semaine: ['week', 12], mois: ['month', 12] };

export async function revenus(periode: Periode, devise: string): Promise<{ debut: string; montant: number }[]> {
  const [unite, n] = UNITE[periode];
  const rows = await q<{ debut: string; montant: string }>(
    `with b as (select generate_series(date_trunc('${unite}', now() at time zone '${fuseau()}') - interval '1 ${unite}' * ${n - 1},
                                       date_trunc('${unite}', now() at time zone '${fuseau()}'), interval '1 ${unite}') as debut)
     select to_char(b.debut, 'YYYY-MM-DD') as debut, coalesce(sum(p.amount_excl_tax - coalesce(p.refunded_amount_excl_tax,0)),0) as montant
     from b left join payments p on date_trunc('${unite}', p.paid_at at time zone '${fuseau()}') = b.debut
       and p.status in ('succeeded','refunded') and coalesce(p.currency,$1) = $1
       and exists (select 1 from orders o where o.uuid = p.order_uuid and o.access_granted_at is null)
     group by b.debut order by b.debut`, [devise]);
  return rows.map((r) => ({ debut: r.debut, montant: num(r.montant) }));
}
