// La lecture d'un compte systeme.io par son API publique. Ce fichier ne sait que lire : une seule méthode (GET) et une
// seule adresse, écrites ici. La clé ne voyage que dans un en-tête, jamais dans une adresse ni dans un message d'erreur.
//
// Les listes se lisent par pages de 100, dans l'ordre des identifiants : `startingAfter` reprend après le dernier reçu.
// Chaque compte a un nombre de demandes par minute (30 sur l'offre gratuite) : au-delà, systeme.io répond 429 et dit
// combien de secondes attendre.
import 'server-only';

const BASE = 'https://api.systeme.io/api';
export const PAR_PAGE = 100;

export type Obj = Record<string, unknown>;
export const estObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const objets = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(estObj) : []);
export const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Un nombre entier, même écrit entre guillemets. */
export const entier = (v: unknown): number | null => { const n = typeof v === 'string' && /^-?\d{1,15}$/.test(v) ? Number(v) : v; return typeof n === 'number' && Number.isSafeInteger(n) ? n : null; };
/** Oui ou non ; null : la réponse ne le dit pas. Un « non » ne se suppose jamais. */
export const ouiNon = (v: unknown): boolean | null => (v === true || v === 1 || v === '1' || v === 'true' ? true : v === false || v === 0 || v === '0' || v === 'false' ? false : null);
/** L'identifiant d'un élément : un nombre chez systeme.io, gardé en texte ici. */
export const ident = (v: unknown): string | null => (entier(v) !== null ? String(v) : typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);

/** statut 0 : pas de réponse, ou une réponse illisible. */
export class ErreurSysteme extends Error {
  constructor(public statut: number, public chemin: string, public attendreS: number | null = null) {
    super(`systeme.io answered ${statut || 'nothing readable'} on ${chemin}`);
  }
}
export const cleRefusee = (e: unknown): boolean => e instanceof ErreurSysteme && (e.statut === 401 || e.statut === 403);
/** Pas de réponse, ou une panne chez eux : le même essai peut réussir plus tard. */
export const passagere = (e: unknown): boolean => e instanceof ErreurSysteme && (e.statut === 0 || e.statut >= 500);
export const introuvable = (e: unknown): boolean => e instanceof ErreurSysteme && (e.statut === 404 || e.statut === 410);

// Une clé collée : des caractères d'en-tête, sans espace.
export const formeDeCle = (v: string): boolean => /^[\x21-\x7e]{16,400}$/.test(v);

function secondes(v: string | null): number {
  const n = v && /^\d{1,6}$/.test(v.trim()) ? Number(v) : v ? Math.ceil((Date.parse(v) - Date.now()) / 1000) : NaN;
  return Number.isFinite(n) ? Math.min(3600, Math.max(1, n)) : 60;
}

export async function lire(cle: string, chemin: string, params: Record<string, string | number> = {}): Promise<unknown> {
  const suite = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  let r: Response, corps: unknown;
  try {
    r = await fetch(`${BASE}${chemin}${suite ? `?${suite}` : ''}`, {
      method: 'GET', headers: { 'X-API-Key': cle, Accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    corps = r.ok ? await r.json() : null;
  } catch {
    throw new ErreurSysteme(0, chemin);
  }
  if (!r.ok) throw new ErreurSysteme(r.status, chemin, r.status === 429 ? secondes(r.headers.get('retry-after')) : null);
  return corps;
}

export async function lireUn(cle: string, chemin: string): Promise<Obj> {
  const o = await lire(cle, chemin);
  if (!estObj(o)) throw new ErreurSysteme(0, chemin);
  return o;
}

export interface Lot { elements: Obj[]; /** L'identifiant après lequel reprendre ; null : la liste est finie. */ suite: string | null }

/** Une page d'une liste. Une liste sans pages (les champs d'un contact) revient entière. */
export async function lireLot(cle: string, chemin: string, apres: string | null = null, params: Record<string, string | number> = {}): Promise<Lot> {
  const o = await lire(cle, chemin, { ...params, limit: PAR_PAGE, order: 'asc', ...(apres ? { startingAfter: apres } : {}) });
  const elements = laListe(o, chemin);
  const dernier = elements.length ? ident(elements[elements.length - 1].id) : null;
  // La réponse dit s'il y a une suite ; si elle ne le dit pas, une page pleine en annonce une. Sans avancer, on tournerait sans fin.
  const encore = estObj(o) ? ouiNon(o.hasMore) ?? elements.length >= PAR_PAGE : false;
  return { elements, suite: encore && dernier && dernier !== apres ? dernier : null };
}
/** Une réponse sans liste n'est pas une liste vide : elle est illisible. */
export function laListe(o: unknown, chemin: string): Obj[] {
  const l = estObj(o) ? o.items : o;
  if (!Array.isArray(l)) throw new ErreurSysteme(0, chemin);
  return objets(l);
}

/** Une liste courte, en entier. */
export async function lireTout(cle: string, chemin: string, params: Record<string, string | number> = {}): Promise<Obj[]> {
  const tout: Obj[] = [];
  for (let apres: string | null = null, n = 0; n < 100; n++) {
    const l: Lot = await lireLot(cle, chemin, apres, params);
    tout.push(...l.elements);
    if (!l.suite) break;
    apres = l.suite;
  }
  return tout;
}

/** Une liste que l'API donne d'un seul tenant : elle n'a ni taille ni ordre à demander. Si elle annonce quand même une suite,
 *  on la demande comme les autres, jusqu'à ce qu'elle n'apporte plus rien. */
export async function lireEntier(cle: string, chemin: string): Promise<Obj[]> {
  const tout = new Map<string, Obj>();
  for (let apres: string | null = null, n = 0; n < 100; n++) {
    const o = await lire(cle, chemin, apres ? { startingAfter: apres } : {}), avant = tout.size;
    let dernier: string | null = null;
    for (const e of laListe(o, chemin)) { const id = ident(e.id) ?? texte(e.slug); if (id) dernier = id; tout.set(id ?? `?${tout.size}`, e); }
    if (tout.size === avant || !dernier || !estObj(o) || ouiNon(o.hasMore) !== true) break;
    apres = dernier;
  }
  return [...tout.values()];
}

/** La clé collée ouvre-t-elle un compte ? */
export async function essayerCle(cle: string): Promise<'ok' | 'refusee' | 'muet'> {
  try { await lire(cle, '/contacts', { limit: 10 }); return 'ok'; } catch (e) {
    if (cleRefusee(e)) return 'refusee';
    // Trop de demandes : la clé est bonne, la lecture attendra.
    return e instanceof ErreurSysteme && e.statut === 429 ? 'ok' : 'muet';
  }
}
