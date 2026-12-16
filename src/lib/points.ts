// Les points et les niveaux, comme chez Skool (help.skool.com, « How do points and levels work? ») : un pouce reçu d'un
// autre membre sur une publication, une réponse ou un commentaire de leçon vaut un point ; son propre pouce ne compte
// pas. Neuf niveaux, aux mêmes seuils que Skool. Le formateur peut nommer les niveaux. Les classements (7 jours,
// 30 jours, depuis le début) ne montrent que les membres : les administrateurs n'y figurent pas.
import 'server-only';
import { q, one } from './db';
import { adminEmails } from './config';
import { ligneOuvre } from './paiements/acces';

export const SEUILS = [0, 5, 20, 65, 155, 515, 2015, 8015, 33015] as const;
export const NIVEAU_MAX = SEUILS.length;

export function niveauDe(points: number): number {
  let n = 1;
  for (let i = 0; i < SEUILS.length; i++) if (points >= SEUILS[i]) n = i + 1;
  return n;
}

/** Les points qui manquent pour passer au niveau suivant (null au dernier niveau). */
export function avantNiveauSuivant(points: number): number | null {
  const n = niveauDe(points);
  return n >= NIVEAU_MAX ? null : SEUILS[n] - points;
}

// Tous les pouces reçus d'un autre membre, avec leur date, sur ce qui est encore visible.
const RECUS = `
  select d.user_id as auteur, v.user_id as votant, v.created_at from communaute_votes v join discussions d on d.id = v.cible
   where d.deleted_at is null and d.hidden_at is null and d.statut = 'publiee'
  union all
  select r.user_id, v.user_id, v.created_at from communaute_votes v join discussion_reponses r on r.id = v.cible
   where r.deleted_at is null and r.hidden_at is null
  union all
  select c.user_id, v.user_id, v.created_at from comment_votes v join comments c on c.id = v.comment_id
   where c.deleted_at is null and c.hidden_at is null`;

export async function pointsDe(ids: string[]): Promise<Map<string, number>> {
  const uniques = [...new Set(ids)];
  if (!uniques.length) return new Map();
  const rows = await q<{ auteur: string; points: number }>(
    `select auteur, count(*)::int as points from (${RECUS}) x where auteur <> votant and auteur = any($1::uuid[]) group by auteur`, [uniques]);
  const m = new Map(uniques.map((id) => [id, 0]));
  for (const r of rows) m.set(r.auteur, Number(r.points));
  return m;
}

export async function niveauxDe(ids: string[]): Promise<Map<string, number>> {
  const p = await pointsDe(ids);
  return new Map([...p].map(([id, pts]) => [id, niveauDe(pts)]));
}

export interface Classe { id: string; name: string | null; prenom: string | null; email: string; photo_maj: Date | null; points: number; total: number }

// Les membres qui ont accès à au moins une formation, administrateurs exclus.
const MEMBRES = `select distinct u.id from users u
  join orders o on o.user_id = u.id and o.deleted_at is null
  join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
  where exists (select 1 from products p where ${ligneOuvre('i', 'p')}) and not u.is_admin and not (u.email = any($1::text[]))`;

/** Le classement d'une période (jours = null : depuis le début), points gagnés sur la période. */
export async function classement(jours: number | null, limite = 10): Promise<Classe[]> {
  return q<Classe>(
    `with membres as (${MEMBRES}),
          recus as (${RECUS}),
          periode as (select auteur, count(*)::int as points from recus
                       where auteur <> votant and ($2::int is null or created_at > now() - make_interval(days => $2::int)) group by auteur),
          total as (select auteur, count(*)::int as total from recus where auteur <> votant group by auteur)
     select u.id, u.name, u.prenom, u.email, u.photo_maj, p.points, coalesce(t.total, 0) as total
     from periode p join membres m on m.id = p.auteur join users u on u.id = p.auteur left join total t on t.auteur = p.auteur
     where p.points > 0 order by p.points desc, u.created_at limit ${Math.min(100, Math.max(1, limite))}`,
    [[...adminEmails()], jours]);
}

/** La part des membres à chaque niveau, de 1 à 9 (en fractions de 1). */
export async function repartition(): Promise<number[]> {
  const rows = await q<{ id: string; total: number }>(
    `with membres as (${MEMBRES}), recus as (${RECUS})
     select m.id, (select count(*)::int from recus r where r.auteur = m.id and r.auteur <> r.votant) as total from membres m`,
    [[...adminEmails()]]);
  const n = Array(NIVEAU_MAX).fill(0);
  for (const r of rows) n[niveauDe(Number(r.total)) - 1]++;
  return n.map((x) => (rows.length ? x / rows.length : 0));
}

// Les noms que le formateur donne aux niveaux (vides : « Niveau N » seul).
export async function nomsNiveaux(): Promise<string[]> {
  const r = await one<{ valeur: string }>(`select valeur from meta where cle = 'niveaux_noms'`);
  let noms: unknown = [];
  try { noms = JSON.parse(r?.valeur ?? '[]'); } catch { noms = []; }
  const l = Array.isArray(noms) ? noms : [];
  return Array.from({ length: NIVEAU_MAX }, (_, i) => (typeof l[i] === 'string' ? l[i].slice(0, 30) : ''));
}

export async function enregistrerNomsNiveaux(noms: string[]): Promise<void> {
  const propres = Array.from({ length: NIVEAU_MAX }, (_, i) => String(noms[i] ?? '').replace(/\s+/g, ' ').trim().slice(0, 30));
  await q(`insert into meta (cle, valeur) values ('niveaux_noms', $1) on conflict (cle) do update set valeur = excluded.valeur`, [JSON.stringify(propres)]);
}

export function libelleNiveau(n: number, noms: string[]): string {
  return noms[n - 1] ? `Niveau ${n} · ${noms[n - 1]}` : `Niveau ${n}`;
}
