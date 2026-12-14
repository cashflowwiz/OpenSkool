// Ce qu'une publication de la Communauté peut porter, revérifié côté serveur : GIF de Giphy, pièces jointes
// (images réduites par le navigateur, PDF), sondage. Rien n'est cru sur parole : type lu dans les octets.
import 'server-only';

export const PIECES_MAX = 4;
export const PIECES_OCTETS_MAX = 4_000_000; // une requête ne dépasse pas 4,5 Mo chez l'hébergeur
export const SONDAGE_MAX = 10;

// Un GIF choisi dans Giphy : seulement une image de media*.giphy.com ou i.giphy.com, sans paramètres.
export function lireGif(v: FormDataEntryValue | null): string | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || !/^(media\d?|i)\.giphy\.com$/.test(u.hostname) || !/^\/media\/[\w./-]+\.(gif|webp)$/.test(u.pathname)) return null;
    return `https://${u.hostname}${u.pathname}`;
  } catch { return null; }
}

function typeReel(b: Buffer): string | null {
  const h = (n: number) => b.subarray(0, n);
  if (h(3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (h(8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a') return 'image/gif';
  if (b.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export interface PieceLue { nom: string; type: string; contenu: Buffer }

export async function lirePieces(f: FormData): Promise<PieceLue[] | string> {
  const fichiers = f.getAll('piece').filter((x): x is File => typeof x === 'object' && x !== null && 'arrayBuffer' in x && (x as File).size > 0);
  if (fichiers.length > PIECES_MAX) return `${PIECES_MAX} pièces jointes au plus.`;
  const total = fichiers.reduce((n, x) => n + x.size, 0);
  if (total > PIECES_OCTETS_MAX) return 'Les pièces jointes dépassent 4 Mo au total.';
  const lues: PieceLue[] = [];
  for (const x of fichiers) {
    const contenu = Buffer.from(await x.arrayBuffer());
    const type = typeReel(contenu);
    if (!type) return 'Pièces jointes acceptées : images (JPEG, PNG, WebP, GIF) et PDF.';
    const nom = (x.name || 'piece').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 120) || 'piece';
    lues.push({ nom, type, contenu });
  }
  return lues;
}

export function lireSondage(f: FormData): string[] | string {
  if (f.get('sondage') !== '1') return [];
  const options = f.getAll('option').map((v) => String(v).replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean);
  if (options.length < 2) return 'Un sondage a au moins deux options.';
  if (options.length > SONDAGE_MAX) return `${SONDAGE_MAX} options au plus.`;
  return options;
}
