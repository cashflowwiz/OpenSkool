// Les briques de sécurité partagées : jetons aléatoires, empreintes, limites de débit, redirections sûres.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { q } from './db';

export function jeton(octets = 32): string {
  return randomBytes(octets).toString('base64url');
}

export function code6(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function empreinte(valeur: string): string {
  return createHash('sha256').update(valeur, 'utf8').digest('hex');
}

export function egaux(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function normaliserEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z0-9-]{2,}$/i.test(e)) return null;
  return e;
}

// Une limite par fenêtre fixe, tenue en base (aucun service en plus). Renvoie true si l'action passe.
export async function limiter(cle: string, max: number, fenetreS: number): Promise<boolean> {
  const debut = new Date(Math.floor(Date.now() / (fenetreS * 1000)) * fenetreS * 1000);
  const [r] = await q<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [cle, debut.toISOString()],
  );
  if (Math.random() < 0.02) await q(`delete from rate_limits where window_start < now() - interval '2 days'`);
  return Number(r.count) <= max;
}

// Une redirection après connexion ne mène qu'à une page de l'espace : jamais vers un autre site.
export function cheminSur(v: unknown, defaut = '/'): string {
  if (typeof v !== 'string' || !v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return defaut;
  if (/[\r\n\t]/.test(v) || v.length > 300) return defaut;
  return v;
}

// L'adresse IP du visiteur, pour les limites de débit seulement (derrière Vercel : x-forwarded-for).
export function ipDe(entetes: Headers): string {
  return (entetes.get('x-forwarded-for')?.split(',')[0] ?? entetes.get('x-real-ip') ?? 'inconnue').trim().slice(0, 64);
}

// N'accepte qu'une adresse web en https (ou http en local), pour les liens saisis par l'administrateur.
export function urlSure(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return u.toString();
    if (u.protocol === 'mailto:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

// Un lien : une adresse http(s), www., ou un nom de domaine connu (exemple.com, t.me/…), même sans « https:// ».
// Sert à refuser les liens externes dans les commentaires des membres.
const LIEN = /(https?:\/\/|www\.)\S|\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|fr|io|net|org|co|me|xyz|ly|gg|app|dev|ai|tv|be|ch|ca|uk|de|es|it|pro|link|live|site|shop|store|to|so|info|biz|ee|gl|gle|us|eu|cc|ws|in|page|online|club|vip)(\/|\b)/i;
export const contientLien = (texte: string): boolean => LIEN.test(texte);
