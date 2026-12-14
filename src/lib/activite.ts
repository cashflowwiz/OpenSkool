// L'activité de l'espace membre et le trafic de la page de vente, pour l'onglet Activité de l'admin.
// Un membre est actif sur une période s'il a une visite (src/lib/visites.ts) qui la touche. Les administrateurs ne
// comptent pas. Jours, semaines et mois dans le fuseau de TIMEZONE.
import 'server-only';
import { q, num } from './db';
import { adminEmails, fuseau } from './config';
import type { Periode } from './metriques';

const TZ = fuseau();
const PARIS = `(now() at time zone '${TZ}')`;
const MEMBRE = `not exists (select 1 from users a where a.id = v.user_id and a.email = any($1::text[]))`;

export interface Activite {
  enLigne: number; dau: number; wau: number; mau: number;
  visites30j: number; dureeMoyenneMin: number; jamaisVenus: number; abonnes: number;
  visiteursJour: number; visiteurs30j: number; vues30j: number; ventes30j: number;
}

export async function activite(): Promise<Activite> {
  const admins = [...adminEmails()];
  const [m] = await q<Record<string, string>>(
    `select
       (select count(distinct v.user_id) from visites v where v.fin > now() - interval '5 minutes' and ${MEMBRE}) as en_ligne,
       (select count(distinct v.user_id) from visites v where (v.fin at time zone '${TZ}') >= date_trunc('day', ${PARIS}) and ${MEMBRE}) as dau,
       (select count(distinct v.user_id) from visites v where v.fin > now() - interval '7 days' and ${MEMBRE}) as wau,
       (select count(distinct v.user_id) from visites v where v.fin > now() - interval '30 days' and ${MEMBRE}) as mau,
       (select count(*) from visites v where v.fin > now() - interval '30 days' and ${MEMBRE}) as visites,
       (select coalesce(avg(extract(epoch from v.fin - v.debut)), 0) / 60 from visites v where v.fin > now() - interval '30 days' and ${MEMBRE}) as duree,
       (select count(distinct u.id) from users u join orders o on o.user_id = u.id and o.deleted_at is null
          join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
          where not (u.email = any($1::text[]))) as abonnes,
       (select count(distinct u.id) from users u join orders o on o.user_id = u.id and o.deleted_at is null
          join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
          where not (u.email = any($1::text[])) and u.last_seen_at is null
            and not exists (select 1 from visites v where v.user_id = u.id)) as jamais,
       (select count(*) from trafic t where t.page = 'vente' and t.jour = ${PARIS}::date) as visiteurs_jour,
       (select count(distinct t.visiteur) from trafic t where t.page = 'vente' and t.jour > ${PARIS}::date - 30) as visiteurs_30j,
       (select coalesce(sum(t.vues), 0) from trafic t where t.page = 'vente' and t.jour > ${PARIS}::date - 30) as vues_30j,
       (select count(*) from orders o where o.access_granted_at is null and o.deleted_at is null
          and o.first_paid_at > now() - interval '30 days') as ventes_30j`, [admins]);
  return {
    enLigne: num(m.en_ligne), dau: num(m.dau), wau: num(m.wau), mau: num(m.mau),
    visites30j: num(m.visites), dureeMoyenneMin: num(m.duree), jamaisVenus: num(m.jamais), abonnes: num(m.abonnes),
    visiteursJour: num(m.visiteurs_jour), visiteurs30j: num(m.visiteurs_30j), vues30j: num(m.vues_30j), ventes30j: num(m.ventes_30j),
  };
}

export type Serie = 'membres' | 'visiteurs';
const UNITE: Record<Periode, [string, number]> = { jour: ['day', 30], semaine: ['week', 12], mois: ['month', 12] };

// Par jour, semaine ou mois : les membres actifs, ou les visiteurs de la page de vente.
export async function serieActivite(serie: Serie, periode: Periode): Promise<{ debut: string; n: number }[]> {
  const [unite, n] = UNITE[periode];
  const bornes = `with b as (select generate_series(date_trunc('${unite}', ${PARIS}) - interval '1 ${unite}' * ${n - 1},
                                     date_trunc('${unite}', ${PARIS}), interval '1 ${unite}') as debut)`;
  const rows = serie === 'membres'
    ? await q<{ debut: string; n: string }>(
      `${bornes}
       select to_char(b.debut, 'YYYY-MM-DD') as debut, count(distinct v.user_id) as n
       from b left join visites v on (v.debut at time zone '${TZ}') < b.debut + interval '1 ${unite}'
         and (v.fin at time zone '${TZ}') >= b.debut and ${MEMBRE}
       group by b.debut order by b.debut`, [[...adminEmails()]])
    : await q<{ debut: string; n: string }>(
      `${bornes}
       select to_char(b.debut, 'YYYY-MM-DD') as debut, count(distinct t.visiteur) as n
       from b left join trafic t on t.page = 'vente' and t.jour >= b.debut::date and t.jour < (b.debut + interval '1 ${unite}')::date
       group by b.debut order by b.debut`);
  return rows.map((r) => ({ debut: r.debut, n: num(r.n) }));
}
