// Le profil d'un membre : prénom (obligatoire), nom, photo, liens (réseaux, business), villes et pays.
// Tout ce qui vient du formulaire est revérifié ici ; la photo arrive déjà réduite par le navigateur (256 px, WebP).
import 'server-only';
import { urlSure } from './securite';

export interface Lieu { ville: string; pays: string }
export const MAX_LIENS = 8;
export const MAX_LIEUX = 5;
const PHOTO_MAX_OCTETS = 300_000;

const texte = (v: FormDataEntryValue | null, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function lireLiens(f: FormData): string[] {
  return [...new Set(f.getAll('lien').map((v) => {
    const t = texte(v, 300);
    return urlSure(/^https?:\/\//i.test(t) ? t : t ? `https://${t}` : '');
  }).filter((x): x is string => Boolean(x)))].slice(0, MAX_LIENS);
}

export function lireLieux(f: FormData): Lieu[] {
  const villes = f.getAll('ville'), pays = f.getAll('pays');
  return villes.map((v, i) => ({ ville: texte(v, 80), pays: texte(pays[i] ?? null, 80) }))
    .filter((l) => l.ville || l.pays).slice(0, MAX_LIEUX);
}

// La photo : une image WebP en data URL, vérifiée par sa signature (RIFF….WEBP) et sa taille. null : pas de changement.
export function lirePhoto(v: FormDataEntryValue | null): Buffer | null {
  const t = typeof v === 'string' ? v : '';
  const m = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(t);
  if (!m) return null;
  const b = Buffer.from(m[1], 'base64');
  if (b.length < 12 || b.length > PHOTO_MAX_OCTETS) return null;
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  return b;
}

// Le nom d'un réseau, lu dans l'adresse, pour l'afficher à côté du lien.
export function nomDuLien(url: string): string {
  const h = new URL(url).hostname.replace(/^www\./, '');
  const connus: Record<string, string> = { 'x.com': 'X', 'twitter.com': 'X', 'instagram.com': 'Instagram', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube',
    'linkedin.com': 'LinkedIn', 'tiktok.com': 'TikTok', 't.me': 'Telegram', 'facebook.com': 'Facebook', 'threads.net': 'Threads', 'github.com': 'GitHub' };
  return connus[h] ?? (h.endsWith('.substack.com') ? 'Substack' : h);
}
