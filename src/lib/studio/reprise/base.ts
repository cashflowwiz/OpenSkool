// Ce que la lecture, l'écriture et le moteur de la reprise partagent : les éléments gardés en base (import_items), le
// point où en est le travail, et l'accès aux pages publiques.
import 'server-only';
import { q, one, tx } from '../../db';
import { champsPersonnalises } from '../contacts-outils/champs';
import type { Requete } from '../ventes/lecture';
import type { Champs } from './traduire';
import type { Chapitre, Note } from './phrases';

/** Ce qu'on reprend, plus « file » et « image » : les fichiers du compte, et les images des pages. */
export const SORTES = ['tag', 'field', 'contact', 'course', 'module', 'lesson', 'enrollment', 'file', 'product', 'price', 'coupon', 'funnel', 'step', 'campaign', 'mail', 'newsletter', 'rule', 'image'] as const;
export type Sorte = (typeof SORTES)[number];

export interface Choix { chapters: Chapitre[]; agreed_emails: boolean; agreed_pages: boolean }
export interface Curseur {
  /** Le rang de la phase en cours, et l'identifiant après lequel reprendre sa liste. */
  phase: number;
  apres?: string | null;
  /** Le rang du prochain élément de cette liste. */
  rang?: number;
  /** Les échecs de suite, et le poids des images déjà copiées. */
  echecs?: number;
  octets?: number;
  /** Ce que systeme.io n'a pas voulu montrer avec cette clé : des noms de phases. */
  refus?: string[];
  /** Pendant la lecture, comment chaque champ s'est présenté ; après, ceux dont la forme n'était pas celle attendue (formes.ts). */
  formes?: Record<string, number>;
  ecarts?: string[];
}
export interface Env {
  /** Le HTML d'une page publique, ou null : absente, protégée, trop lourde. */
  page: (url: string) => Promise<string | null>;
  /** Les octets d'une image. « distante » : elle existe, mais ne se copie pas (trop lourde, muette). */
  image: (url: string) => Promise<Buffer | 'absente' | 'distante'>;
}
export interface Contexte { id: string; cle: string; choix: Choix; c: Curseur; env: Env }
/** Une phase avance d'un pas à chaque appel, et rend vrai quand elle est finie. `pour` : les chapitres qui en ont besoin. */
export interface Phase { nom: string; pour: Chapitre[] | null; pas: (x: Contexte) => Promise<boolean> }

// Postgres refuse le caractère nul et une moitié d'émoji dans du JSON.
const propre = (s: string): string => s.replace(/\u0000/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
export const enJson = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (typeof x === 'string' ? propre(x) : x));

// ── Les éléments ────────────────────────────────────────────────────────────────────────────────────────────
export interface Element { kind: Sorte; id: string; parent?: string | null; position?: number; name: string; data: unknown; notes?: Note[]; state?: 'read' | 'skipped' }
export interface Ligne<T = Record<string, unknown>> {
  kind: Sorte; remote_id: string; parent_id: string | null; position: number; name: string; data: T; local_id: string | null; state: 'read' | 'done' | 'kept' | 'skipped'; notes: Note[]; applied: Record<string, unknown> | null;
}

/** Garde des éléments lus. Déjà vu lors d'un passage précédent : sa ligne est reprise, avec ce qu'il est devenu ici. */
export async function poser(importId: string, elements: Element[]): Promise<void> {
  const uniques = [...new Map(elements.map((e) => [`${e.kind}:${e.id}`, e])).values()];
  for (let i = 0; i < uniques.length; i += 200) {
    await q(
      `insert into import_items (kind, remote_id, import_id, position, parent_id, name, data, state, notes)
       select x.kind, x.id, $1, x.position, x.parent, x.name, x.data, x.state, x.notes
       from jsonb_to_recordset($2::jsonb) as x(kind text, id text, position int, parent text, name text, data jsonb, state text, notes jsonb)
       on conflict (kind, remote_id) do update set import_id = excluded.import_id, position = excluded.position, parent_id = excluded.parent_id, name = excluded.name,
         data = excluded.data, state = excluded.state, notes = excluded.notes`,
      [importId, enJson(uniques.slice(i, i + 200).map((e) => ({ kind: e.kind, id: e.id, position: e.position ?? 0, parent: e.parent ?? null, name: e.name.slice(0, 300), data: e.data ?? {}, state: e.state ?? 'read', notes: e.notes ?? [] })))]);
  }
}

const COLONNES = `kind, remote_id, parent_id, position, name, data, local_id, state, notes, applied`;
/** Ce dont il reste le détail à lire. */
export const A_LIRE = `data ? 'a_lire'`;
/** Les prochains éléments lus d'une sorte, dans l'ordre du compte. */
export async function prochains<T>(importId: string, kind: Sorte, n: number, ou = 'true'): Promise<Ligne<T>[]> {
  return q<Ligne<T>>(`select ${COLONNES} from import_items where import_id = $1 and kind = $2 and state = 'read' and ${ou} order by position, remote_id limit $3`, [importId, kind, n]);
}
export const enfants = <T>(importId: string, kind: Sorte, parent: string): Promise<Ligne<T>[]> =>
  q<Ligne<T>>(`select ${COLONNES} from import_items where import_id = $1 and kind = $2 and parent_id = $3 order by position, remote_id`, [importId, kind, parent]);
export const element = <T>(kind: Sorte, id: string): Promise<Ligne<T> | null> => one<Ligne<T>>(`select ${COLONNES} from import_items where kind = $1 and remote_id = $2`, [kind, id]);

/** Des notes ajoutées à celles d'un élément. Ce que la lecture a déjà prévu, l'écriture ne le redit pas. */
export const AJOUTER_NOTES = (p: string): string =>
  `notes || coalesce((select jsonb_agg(n) from jsonb_array_elements(${p}::jsonb) n where not exists (select 1 from jsonb_array_elements(notes) m where m->>'c' = n->>'c' and m->>'v' is not distinct from n->>'v')), '[]')`;
/** Dit ce qu'un élément est devenu : créé, déjà là, ou laissé de côté. Les notes s'ajoutent à celles de la lecture. */
export async function ranger(t: Requete, e: { kind: Sorte; remote_id: string }, state: 'done' | 'kept' | 'skipped', o: { local?: string | null; notes?: Note[]; applied?: Record<string, unknown> } = {}): Promise<void> {
  await t(`update import_items set state = $3, local_id = coalesce($4::uuid, local_id), notes = ${AJOUTER_NOTES('$5')}, applied = coalesce($6::jsonb, applied) where kind = $1 and remote_id = $2`,
    [e.kind, e.remote_id, state, o.local ?? null, enJson(o.notes ?? []), o.applied ? enJson(o.applied) : null]);
}

/** Ce qui est déjà ici d'un passage précédent, et que l'écriture ne touchera pas. Une étape dont la page n'a pas eu le temps
 *  d'être écrite reste à faire. */
export const DEJA_LA = `case when i.kind = 'step' then i.local_id is not null and not exists (select 1 from funnel_steps s where s.id = i.local_id and s.draft is null and not exists (select 1 from page_revisions r where r.step_id = s.id))
  else i.local_id is not null or i.applied is not null end`;
/** Ce qui reste d'un élément une fois écrit : de quoi retrouver, au passage suivant, une page, une formation ou un prix. */
export const DATA_GARDEE = `case when kind = 'step' and data ? 'url' then jsonb_build_object('url', data->'url', 'produit', data->'produit') when kind = 'course' and data ? 'url' then jsonb_build_object('url', data->'url')
  when kind = 'price' and data ? 'plan' then jsonb_build_object('plan', data->'plan') when kind = 'file' then data end`;

/** Écrit le prochain élément d'une sorte ; vrai quand il n'en reste plus. */
export async function un<T>(x: Contexte, kind: Sorte, faire: (l: Ligne<T>) => Promise<void>): Promise<boolean> {
  const [l] = await prochains<T>(x.id, kind, 1);
  if (!l) return true;
  await essayer(l, () => faire(l));
  return false;
}
/** Un élément que la base refuse deux fois est laissé de côté et signalé : il n'arrête pas les autres. */
export async function essayer(l: Ligne<unknown>, faire: () => Promise<unknown>): Promise<void> {
  for (let n = 1; ; n++) {
    try { await faire(); return; } catch (e) {
      // La base est tombée : la tâche recommencera. Sinon, c'est cet élément qui ne passe pas.
      await q(`select 1`);
      if (n < 2) continue;
      console.error(`[reprise] ${l.kind} ${l.remote_id}: ${(e as Error).message}`);
      await ranger(q, l, 'skipped', { notes: [{ c: 'echec', v: l.name }] });
      return;
    }
  }
}

/** Crée un élément dans une transaction qui le tient : deux exécutants ne peuvent pas le créer deux fois. */
export const creer = (l: { kind: Sorte; remote_id: string }, faire: (t: Requete) => Promise<void>): Promise<void> => tx(async (t) => {
  const [libre] = await t(`select 1 from import_items where kind = $1 and remote_id = $2 and state = 'read' for update`, [l.kind, l.remote_id]);
  if (libre) await faire(t);
});

// ── Les champs des contacts ─────────────────────────────────────────────────────────────────────────────────
/** Nos clés pour les champs du compte, telles que la lecture des champs les a décidées. */
export async function champsDuCompte(importId: string): Promise<Champs> {
  const [lus, ici] = await Promise.all([q<{ remote_id: string; data: { cle?: string } | null }>(`select remote_id, data from import_items where import_id = $1 and kind = 'field'`, [importId]), champsPersonnalises()]);
  const parCle = new Map(ici.map((c) => [c.key, c]));
  return new Map(lus.flatMap((l) => (l.data?.cle ? [[l.remote_id, { cle: l.data.cle, ici: parCle.get(l.data.cle) ?? null }] as const] : [])));
}
