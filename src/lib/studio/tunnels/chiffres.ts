// Les chiffres des tunnels : visiteurs uniques, passages, inscrits, ventes, revenu.
//
// Le revenu est l'argent réellement encaissé à l'achat (charges « initial » et « upsell », remboursements déduits), pas
// le prix affiché : un essai gratuit compte zéro. Une charge couvre parfois plusieurs étapes (bon de commande, puis
// upsells) : l'encaissé d'une vente se répartit entre ses étapes au prorata de leurs montants. Les renouvellements
// d'abonnement n'y sont pas.
import 'server-only';
import { q } from '../../db';
import { montant } from '../argent';
import { ventesComptees } from '../ventes/reglages';

export interface Chiffres { visiteurs: number; inscrits: number; ventes: number; revenu: { devise: string; cents: number }[] }
export interface ChiffresEtape extends Chiffres { passes: number }
export const PERIODES = [7, 30, 90] as const;

const vide = (): Chiffres => ({ visiteurs: 0, inscrits: 0, ventes: 0, revenu: [] });
const jours = (n: number) => Math.min(Math.max(Math.round(n), 1), 365);

export const afficherRevenu = (r: Chiffres['revenu']): string => {
  const l = r.filter((x) => x.cents !== 0);
  return l.length ? l.map((x) => montant(x.cents, x.devise)).join(' + ') : '—';
};

// L'encaissé de chaque vente payée de la période. En ligne, les commandes d'essai ne comptent pas.
const VENTES = `select v.id, v.funnel_id, v.currency,
    coalesce((select sum(c.amount_cents - c.refunded_cents) from charges c
      where c.sale_id = v.id and c.kind in ('initial','upsell') and c.status in ('succeeded','partially_refunded','refunded')), 0) as encaisse
  from sales v where ${ventesComptees('v')} and v.status in ('paid','partially_refunded') and v.created_at >= now() - make_interval(days => $2)`;

/** Par tunnel, sur les derniers jours. */
export async function chiffresTunnels(ids: string[], periode = 30): Promise<Map<string, Chiffres>> {
  const r = new Map<string, Chiffres>(ids.map((id) => [id, vide()]));
  if (!ids.length) return r;
  const n = jours(periode);
  const [vues, inscrits, ventes] = await Promise.all([
    q<{ id: string; n: number }>(`select s.funnel_id as id, count(distinct v.visitor)::int as n from page_views v join funnel_steps s on s.id = v.step_id
       where s.funnel_id = any($1::uuid[]) and v.at >= now() - make_interval(days => $2) group by 1`, [ids, n]),
    q<{ id: string; n: number }>(`select data->>'funnel_id' as id, count(distinct contact_id)::int as n from events
       where type = 'form.submitted' and data->>'funnel_id' = any($1::text[]) and at >= now() - make_interval(days => $2) group by 1`, [ids, n]),
    q<{ id: string; currency: string; n: number; cents: number }>(`select funnel_id as id, currency, count(*)::int as n, sum(encaisse)::bigint as cents
       from (${VENTES} and v.funnel_id = any($1::uuid[])) x group by 1, 2 order by 2`, [ids, n]),
  ]);
  for (const x of vues) if (r.has(x.id)) r.get(x.id)!.visiteurs = Number(x.n);
  for (const x of inscrits) if (r.has(x.id)) r.get(x.id)!.inscrits = Number(x.n);
  for (const x of ventes) { const c = r.get(x.id); if (c) { c.ventes += Number(x.n); c.revenu.push({ devise: x.currency, cents: Number(x.cents) }); } }
  return r;
}

/**
 * Par étape d'un tunnel. `passes` : les visiteurs de l'étape vus ensuite sur une étape placée plus loin. Un « oui » à un
 * upsell saute le downsell : ce visiteur a bien continué, même sans passer par l'étape voisine.
 */
export async function chiffresEtapes(tunnelId: string, periode: number): Promise<Map<string, ChiffresEtape>> {
  const n = jours(periode);
  const r = new Map<string, ChiffresEtape>();
  const [vues, inscrits, ventes] = await Promise.all([
    q<{ id: string; visiteurs: number; passes: number }>(
      `with v as (
         select pv.step_id, s.position, pv.visitor, min(pv.at) as premier, max(pv.at) as dernier
         from page_views pv join funnel_steps s on s.id = pv.step_id
         where s.funnel_id = $1 and pv.at >= now() - make_interval(days => $2) group by 1, 2, 3)
       select a.step_id as id, count(*)::int as visiteurs,
         (count(*) filter (where exists (select 1 from v b where b.visitor = a.visitor and b.position > a.position and b.dernier >= a.premier)))::int as passes
       from v a group by 1`, [tunnelId, n]),
    q<{ id: string; n: number }>(`select data->>'step_id' as id, count(distinct contact_id)::int as n from events
       where type = 'form.submitted' and data->>'funnel_id' = $1 and at >= now() - make_interval(days => $2) group by 1`, [tunnelId, n]),
    q<{ id: string; currency: string; n: number; cents: number }>(
      `with v as (${VENTES}), l as (
         select i.sale_id, i.step_id, sum(greatest(i.amount_cents - i.discount_cents, 0)) as net
         from sale_items i join v on v.id = i.sale_id where i.status in ('paid','refunded') group by 1, 2)
       select l.step_id as id, v.currency, count(distinct l.sale_id)::int as n,
         round(sum(case when t.total > 0 then v.encaisse * l.net / t.total else 0 end))::bigint as cents
       from l join v on v.id = l.sale_id
       join (select sale_id, sum(net) as total from l group by 1) t on t.sale_id = l.sale_id
       join funnel_steps s on s.id = l.step_id and s.funnel_id = $1
       group by 1, 2 order by 2`, [tunnelId, n]),
  ]);
  const de = (id: string) => { if (!r.has(id)) r.set(id, { ...vide(), passes: 0 }); return r.get(id)!; };
  for (const x of vues) { const c = de(x.id); c.visiteurs = Number(x.visiteurs); c.passes = Number(x.passes); }
  for (const x of inscrits) if (x.id) de(x.id).inscrits = Number(x.n);
  for (const x of ventes) { const c = de(x.id); c.ventes += Number(x.n); c.revenu.push({ devise: x.currency, cents: Number(x.cents) }); }
  return r;
}
