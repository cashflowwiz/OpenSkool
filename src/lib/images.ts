// Les images envoyées depuis l'admin (couverture d'une formation, fond d'un encart). Le navigateur les réduit
// en WebP (1920 px au plus) et les envoie en base64 dans un champ caché ; ici, on vérifie leur vrai type par leurs
// premiers octets et leur poids avant de les garder.
import 'server-only';
import { one } from './db';

export const OCTETS_MAX = 3_000_000;

function typeReel(b: Buffer): string | null {
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png';
  return null;
}

// Lit le champ <nom> du formulaire : l'adresse gardée, une nouvelle image envoyée (<nom>_fichier), ou rien.
// Rend l'adresse à enregistrer, ou une erreur.
export async function lireChampImage(f: FormData, nom: string): Promise<{ url: string | null } | { erreur: string }> {
  return garderImage(String(f.get(`${nom}_fichier`) ?? ''), String(f.get(nom) ?? '').trim());
}

// Lit une liste d'images (components/ChampImages) : en JSON, des adresses déjà gardées et de nouvelles images.
export async function lireChampImages(f: FormData, nom: string, max: number): Promise<{ urls: string[] } | { erreur: string }> {
  let liste: unknown;
  try { liste = JSON.parse(String(f.get(nom) || '[]')); } catch { return { erreur: 'These images can\'t be read.' }; }
  if (!Array.isArray(liste) || liste.some((x) => typeof x !== 'string')) return { erreur: 'These images can\'t be read.' };
  if (liste.length > max) return { erreur: `${max} images at most.` };
  const urls: string[] = [];
  for (const x of liste as string[]) {
    const r = x.startsWith('data:') ? await garderImage(x, '') : await garderImage('', x);
    if ('erreur' in r) return r;
    if (r.url) urls.push(r.url);
  }
  return { urls };
}

/** Garde une image dont on tient les octets (envoyée, ou copiée d'un autre outil), après avoir vérifié son vrai type. */
export async function enregistrerOctets(b: Buffer): Promise<{ id: string; type: string } | { erreur: string }> {
  if (b.length > OCTETS_MAX) return { erreur: 'This image is too large (3 MB max).' };
  const type = typeReel(b);
  if (!type) return { erreur: 'Only JPEG, PNG or WebP images are accepted.' };
  const r = await one<{ id: string }>(`insert into images (contenu, type) values ($1, $2) returning id`, [b, type]);
  return { id: r!.id, type };
}

async function garderImage(donnee: string, garde: string): Promise<{ url: string | null } | { erreur: string }> {
  if (donnee) {
    const m = donnee.match(/^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return { erreur: 'This image can\'t be read.' };
    const r = await enregistrerOctets(Buffer.from(m[2], 'base64'));
    return 'erreur' in r ? r : { url: `/api/image/${r.id}` };
  }
  if (!garde) return { url: null };
  // L'adresse gardée telle quelle : une image du site, une image envoyée, ou une adresse https (seul l'admin écrit ce champ).
  if (/^\/[a-z0-9-]+\.(avif|webp|jpg|jpeg|png)$/i.test(garde) || /^\/api\/image\/[0-9a-f-]{36}$/i.test(garde)) return { url: garde };
  if (/^https:\/\/[^\s"'<>]+$/.test(garde) && garde.length <= 500) return { url: garde };
  return { erreur: 'This image URL isn’t recognized.' };
}
