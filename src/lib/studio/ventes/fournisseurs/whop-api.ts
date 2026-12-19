// Les appels à l'API de Whop pour les ventes du studio : le compte de la clé, une version d'API fixe, une clé
// d'idempotence sur chaque demande qui débite, et un délai assez long pour qu'une banque réponde.
//
// Whop a deux mondes séparés, le réel et le bac à sable (sandbox.whop.com), avec des clés qui se ressemblent : on
// demande aux deux à qui est la clé, une seule fois, et la réponse est gardée.
import 'server-only';
import { createHash } from 'node:crypto';
import { one, q } from '../../../db';
import { lireReglage } from '../../../reglages';
import { estObj, txt, type Obj } from './stripe-api';

export const WHOP_VERSION = '2026-12-16-2';
const BASES = { live: 'https://api.whop.com/api/v1', test: 'https://sandbox-api.whop.com/api/v1' } as const;
export type ModeWhop = keyof typeof BASES;
export interface CompteWhop { id: string; mode: ModeWhop }

export class ErreurWhop extends Error {
  constructor(public statut: number, public chemin: string, public code: string | null, public detail: string | null) {
    super(`Whop ${statut} on ${chemin}: ${code ?? 'error'}${detail ? ` (${detail})` : ''}`);
  }
}
/** Whop a compris la demande et l'a refusée : la rejouer ne changerait rien. */
export const estRefus = (e: unknown): e is ErreurWhop => e instanceof ErreurWhop && e.statut >= 400 && e.statut < 500 && e.statut !== 409 && e.statut !== 429 && e.code !== 'idempotency_key_mismatch';

async function envoyer(base: string, cle: string, chemin: string, opts: { methode?: 'GET' | 'POST'; corps?: Obj; idempotence?: string; delai?: number } = {}): Promise<Obj> {
  const methode = opts.methode ?? 'GET';
  const r = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: {
      Authorization: `Bearer ${cle}`, 'Api-Version-Date': WHOP_VERSION,
      ...(methode === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.idempotence ? { 'Idempotency-Key': opts.idempotence } : {}),
    },
    body: methode === 'POST' ? JSON.stringify(opts.corps ?? {}) : undefined,
    signal: AbortSignal.timeout(opts.delai ?? 15_000),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => null)) as unknown;
  if (!r.ok || !estObj(j)) {
    const e = estObj(j) && estObj(j.error) ? j.error : {};
    throw new ErreurWhop(r.status, chemin.split('?')[0], txt(e.code) ?? txt(e.type), txt(e.message)?.slice(0, 200) ?? null);
  }
  return j;
}

/** À qui est cette clé, dans le monde réel puis dans le bac à sable ; null si aucun des deux ne la connaît. */
export async function compteDeLaCleWhop(cle: string): Promise<CompteWhop | null> {
  for (const mode of ['live', 'test'] as const) {
    try {
      const id = txt((await envoyer(BASES[mode], cle, '/accounts/me')).id);
      if (id && /^biz_[A-Za-z0-9]+$/.test(id)) return { id, mode };
    } catch (e) {
      if (!(e instanceof ErreurWhop) || e.statut !== 401) throw e;
    }
  }
  return null;
}

const repere = (cle: string) => `whop:compte:${createHash('sha256').update(cle).digest('hex').slice(0, 16)}`;

// Ce que la clé doit pouvoir faire. Les trois premières ne se vérifient qu'en encaissant ou en remboursant.
export const PERMISSIONS_WHOP = ['payment:charge', 'plan:create', 'payment:manage', 'payment:basic:read', 'payment:setup_intent:read', 'payment:dispute:read', 'member:basic:read', 'company:basic:read'];

// Le nom de la permission de lecture qui manque à la clé, ou null.
async function permissionManquante(cle: string, mode: ModeWhop): Promise<string | null> {
  for (const [chemin, permission] of [['/payments?first=1', 'payment:basic:read'], ['/setup_intents?first=1', 'payment:setup_intent:read'], ['/disputes?first=1', 'payment:dispute:read'], ['/members?first=1', 'member:basic:read']]) {
    try { await envoyer(BASES[mode], cle, chemin); }
    catch (e) { if (e instanceof ErreurWhop && e.statut === 403) return permission; if (!estRefus(e)) throw e; }
  }
  return null;
}

/** Une clé collée par l'administrateur : ce qui l'empêche de servir, ou null. */
export async function verifierCleWhop(cle: string): Promise<string | null> {
  const manque = (p: string) => `This key is missing a permission: ${p}. Add it in Whop, then save the key again.`;
  let c: CompteWhop | null;
  try { c = await compteDeLaCleWhop(cle); } catch (e) { if (e instanceof ErreurWhop && e.statut === 403) return manque('company:basic:read'); throw e; }
  if (!c) return 'Whop rejected this key.';
  const p = await permissionManquante(cle, c.mode);
  return p ? manque(p) : null;
}

/** Le compte Whop branché ; null sans clé, ou si Whop ne la connaît pas. */
export async function compteWhop(): Promise<CompteWhop | null> {
  const cle = await lireReglage('WHOP_API_KEY');
  if (!cle) return null;
  const connu = await one<{ ref: string }>(`select ref from stripe_refs where cle = $1`, [repere(cle)]);
  if (connu) { const [mode, id] = connu.ref.split(':'); return { id, mode: mode === 'live' ? 'live' : 'test' }; }
  const c = await compteDeLaCleWhop(cle);
  if (c) await q(`insert into stripe_refs (cle, ref) values ($1, $2) on conflict (cle) do nothing`, [repere(cle), `${c.mode}:${c.id}`]);
  return c;
}

async function appeler(chemin: string, opts: Parameters<typeof envoyer>[3] = {}): Promise<Obj> {
  const [cle, compte] = [await lireReglage('WHOP_API_KEY'), await compteWhop()];
  if (!cle || !compte) throw new Error('Whop key missing.');
  return envoyer(BASES[compte.mode], cle, chemin, opts);
}
export const lireWhop = (chemin: string): Promise<Obj> => appeler(chemin);

/** Une écriture. Sans réponse, la même demande (même clé) repart une fois : Whop ne l'exécute jamais deux fois. */
export async function ecrireWhop(chemin: string, corps: Obj, idempotence: string): Promise<Obj> {
  const demande = () => appeler(chemin, { methode: 'POST', corps, idempotence, delai: 30_000 });
  try { return await demande(); } catch (e) {
    if (e instanceof ErreurWhop && e.statut < 500) throw e;
    return demande();
  }
}

/** Les pages d'une liste, de la plus récente à la plus ancienne, jusqu'à ce que `garder` trouve. */
export async function chercherWhop(chemin: string, params: Record<string, string>, garder: (o: Obj) => boolean): Promise<Obj | null> {
  let apres: string | null = null;
  for (let i = 0; i < 20; i++) {
    const r: Obj = await lireWhop(`${chemin}?${new URLSearchParams({ ...params, first: '100', ...(apres ? { after: apres } : {}) })}`);
    const trouve = (Array.isArray(r.data) ? r.data.filter(estObj) : []).find(garder);
    if (trouve) return trouve;
    const page: Obj = estObj(r.page_info) ? r.page_info : {};
    apres = page.has_next_page === true ? txt(page.end_cursor) : null;
    if (!apres) return null;
  }
  return null;
}

// Un montant Whop : { amount: "10.00", currency: "usd" }, ou un nombre.
export function argentWhop(v: unknown): { cents: number; devise: string | null } | null {
  const n = estObj(v) ? v.amount : v;
  const x = typeof n === 'number' ? n : typeof n === 'string' && /^-?\d+(\.\d+)?$/.test(n.trim()) ? Number(n) : NaN;
  return Number.isFinite(x) ? { cents: Math.round(x * 100), devise: (estObj(v) ? txt(v.currency) : null)?.toUpperCase() ?? null } : null;
}

// Le motif d'un refus, dit simplement ; les motifs sensibles (carte volée, fraude) restent vagues.
export function direRefusWhop(code: string | null): string {
  if (code === 'insufficient_funds') return 'Your card has insufficient funds. Try another card.';
  if (code === 'expired_card') return 'Your card has expired. Try another card.';
  if (code && /^invalid_(card_number|cvc|cvc_or_expiration|expiration)/.test(code)) return 'Check your card details and try again.';
  if (code === 'price_too_low') return 'This amount is too small to be paid by card.';
  return 'Your card was declined. Try another card, or contact your bank.';
}
