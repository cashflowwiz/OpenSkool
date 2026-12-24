// Le moteur de la reprise : un passage lit le compte, attend le oui de la personne, puis écrit ici. Il avance par tours
// de quelques secondes dans les tâches différées (taches.ts), et garde en base où il en est après chaque pas : fermer la
// page, redémarrer le serveur ou attendre systeme.io ne fait rien perdre.
import 'server-only';
import { q, one } from '../../db';
import { OCTETS_MAX } from '../../images';
import { lireReglage } from '../../reglages';
import { annuler, planifier } from '../taches';
import { AppelRefuse, lirePublic } from '../webhooks/appel';
import { DATA_GARDEE, enJson, type Choix, type Contexte, type Curseur, type Env } from './base';
import { ErreurSysteme, essayerCle, passagere } from './api';
import { ecarts } from './formes';
import { LECTURE } from './lecture';
import { ECRITURE } from './ecriture';
import { PARTIES, type Arret } from './phrases';

export type Etat = 'reading' | 'ready' | 'writing' | 'done' | 'stopped';
export interface Passage {
  id: string; status: Etat; choices: Choix; cursor: Curseur; error: Arret | null; resume_at: string | null;
  started_at: string; confirmed_at: string | null; finished_at: string | null; updated_at: string;
}
const COLONNES = `id, status, choices, cursor, error, resume_at, started_at, confirmed_at, finished_at, updated_at`;
export const lePassage = (id: string): Promise<Passage | null> => one<Passage>(`select ${COLONNES} from imports where id = $1`, [id]);
export const dernierPassage = (): Promise<Passage | null> => one<Passage>(`select ${COLONNES} from imports order by started_at desc limit 1`);

/** Ce qu'un passage est en train de lire. */
export const enCours = (p: Passage): string => { const nom = PARTIES[LECTURE[p.cursor.phase ?? 0]?.nom ?? '']; return nom ? `${nom}…` : 'Almost done…'; };

const cleTache = (id: string) => `reprise:${id}`;
const planifierSuite = (id: string, quand = new Date()) => planifier('reprise.avancer', { id }, quand, cleTache(id));

// ── Les pages et les images publiques ───────────────────────────────────────────────────────────────────────
const PAGE_MAX = 8_000_000;
async function essayerDeuxFois<T>(faire: () => Promise<T>): Promise<T> {
  try { return await faire(); } catch (e) { if (e instanceof AppelRefuse) throw e; return faire(); }
}
const ENV: Env = {
  async page(url) {
    try {
      const r = await essayerDeuxFois(() => lirePublic(url, PAGE_MAX, 'text/html'));
      return r.statut === 200 && r.type === 'text/html' ? r.contenu.toString('utf8') : null;
    } catch { return null; }
  },
  async image(url) {
    try {
      const r = await essayerDeuxFois(() => lirePublic(url, OCTETS_MAX, 'image/webp,image/png,image/jpeg'));
      return r.statut === 200 ? r.contenu : r.statut === 404 || r.statut === 410 ? 'absente' : 'distante';
    } catch { return 'distante'; }
  },
};

// ── Avancer ─────────────────────────────────────────────────────────────────────────────────────────────────
// Les attentes quand systeme.io ne répond plus. Au bout, le passage s'arrête et attend que la personne le relance.
const ATTENTES_S = [5, 20, 60, 180, 600, 1800];
// Le compte répond mais pas cette liste-là : après ces essais, elle est laissée de côté et signalée.
const ESSAIS_PAR_PARTIE = 4;

/** Fait avancer un passage pendant quelques secondes, puis se replanifie. Rejoué, il reprend au dernier pas gardé. */
export async function avancer(id: string, env: Env = ENV, dureeMs = 8_000): Promise<void> {
  const p = await lePassage(id);
  if (!p || (p.status !== 'reading' && p.status !== 'writing')) return;
  const lit = p.status === 'reading', cle = lit ? await lireReglage('SYSTEME_IO_API_KEY') : '';
  if (cle === null) return arreter(id, 'cle_absente');
  const phases = lit ? LECTURE : ECRITURE;
  const x: Contexte = { id, cle, choix: p.choices, c: { ...p.cursor, phase: p.cursor.phase ?? 0 }, env };
  const fin = Date.now() + dureeMs;
  const suivante = () => { x.c.phase++; delete x.c.apres; delete x.c.rang; delete x.c.echecs; };
  // Faux : la personne a arrêté le passage pendant ce pas.
  const garder = async (attendreS = 0): Promise<boolean> => Boolean(await one(
    `update imports set cursor = $2::jsonb, resume_at = case when $4::int > 0 then now() + make_interval(secs => $4::int) else null end, updated_at = now() where id = $1 and status = $3 returning id`,
    [id, enJson(x.c), p.status, attendreS]));
  const reprendreDans = async (s: number) => { if (await garder(s)) await planifierSuite(id, new Date(Date.now() + s * 1000)); };

  do {
    const phase = phases[x.c.phase];
    if (!phase) return terminer(id, p.status, x.c);
    const voulue = (!phase.pour || phase.pour.some((c) => x.choix.chapters.includes(c))) && !(lit && x.c.refus?.includes(phase.nom));
    try {
      if (!voulue || await phase.pas(x)) suivante();
      else delete x.c.echecs;
    } catch (e) {
      if (!(e instanceof ErreurSysteme)) throw e;
      if (e.statut === 429) return reprendreDans(e.attendreS ?? 60);
      if (e.statut === 401) return arreter(id, 'cle_refusee', x.c);
      const n = passagere(e) ? (x.c.echecs ?? 0) + 1 : 0;
      x.c.echecs = n;
      // n = 0 : systeme.io a répondu non (403, 404), cette partie du compte n'est pas ouverte à cette clé. Le reste suit.
      if (n === 0 || (n >= ESSAIS_PAR_PARTIE && (await essayerCle(cle)) === 'ok')) { x.c.refus = [...new Set([...(x.c.refus ?? []), phase.nom])]; suivante(); }
      else if (n > ATTENTES_S.length) return arreter(id, 'muet', { ...x.c, echecs: 0 });
      else return reprendreDans(ATTENTES_S[n - 1]);
    }
    if (!(await garder())) return;
  } while (Date.now() < fin);
  await planifierSuite(id);
}

async function terminer(id: string, status: Etat, c: Curseur): Promise<void> {
  const suite: Curseur = { phase: 0, refus: c.refus, ecarts: status === 'reading' ? ecarts(c.formes) : c.ecarts };
  await q(`update imports set status = $2, cursor = $3::jsonb, resume_at = null, updated_at = now(), finished_at = case when $2 = 'done' then now() end where id = $1 and status = $4`,
    [id, status === 'reading' ? 'ready' : 'done', enJson(suite), status]);
}
async function arreter(id: string, code: Arret, c?: Curseur): Promise<void> {
  await q(`update imports set status = 'stopped', error = $2, cursor = coalesce($3::jsonb, cursor), resume_at = null, updated_at = now() where id = $1 and status in ('reading','writing')`, [id, code, c ? enJson(c) : null]);
}

// ── Ce que fait la personne ─────────────────────────────────────────────────────────────────────────────────
/** Commence un passage. null : un autre n'est pas fini. */
export async function commencer(choix: Choix): Promise<string | null> {
  const p = await one<{ id: string }>(`insert into imports (choices) values ($1::jsonb) on conflict ((true)) where status in ('reading','ready','writing') do nothing returning id`, [enJson(choix)]);
  if (!p) return null;
  await oublierLu(p.id);
  await planifierSuite(p.id);
  return p.id;
}
/** Le oui, devant l'aperçu : l'écriture commence. */
export async function confirmer(id: string): Promise<boolean> {
  const p = await one(`update imports set status = 'writing', confirmed_at = now(), updated_at = now() where id = $1 and status = 'ready' returning id`, [id]);
  if (p) await planifierSuite(id);
  return Boolean(p);
}
/** Arrête un passage. Pendant l'écriture, ce qui est déjà là reste et la suite attend ; avant, ce qui a été lu est oublié. */
export async function interrompre(id: string): Promise<void> {
  const p = await one<{ confirmed_at: string | null }>(`update imports set status = 'stopped', error = case when confirmed_at is null then 'abandon' else 'pause' end, resume_at = null, updated_at = now() where id = $1 and status in ('reading','ready','writing','stopped') returning confirmed_at`, [id]);
  await annuler(cleTache(id));
  if (p && !p.confirmed_at) await oublierLu(null);
}
/** Reprend là où le passage s'était arrêté. */
export async function continuer(id: string): Promise<boolean> {
  const p = await one(
    `update imports set status = case when confirmed_at is null then 'reading' else 'writing' end, error = null, resume_at = null, updated_at = now()
     where id = $1 and status = 'stopped' and error <> 'abandon' and not exists (select 1 from imports where status in ('reading','ready','writing')) returning id`, [id]);
  if (p) await planifierSuite(id);
  return Boolean(p);
}

// Ce qu'un passage arrêté avait lu sans l'écrire ne reste pas en base : ce sont des coordonnées. Ce qui a déjà un
// équivalent ici garde son lien, pour que le passage suivant le retrouve.
async function oublierLu(sauf: string | null): Promise<void> {
  const ou = `state in ('read','skipped') and ($1::uuid is null or import_id <> $1::uuid)`;
  await q(`delete from import_items where ${ou} and local_id is null and applied is null`, [sauf]);
  await q(`update import_items set state = 'kept', data = ${DATA_GARDEE}, notes = '[]', name = case when kind in ('contact','enrollment') then '' else name end where ${ou}`, [sauf]);
}
