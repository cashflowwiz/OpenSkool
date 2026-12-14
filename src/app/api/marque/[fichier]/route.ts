// Les fichiers publics de la marque, déposés dans l'admin : le logo, l'icône d'onglet et l'image de partage.
// PNG, JPEG ou WebP seulement (jamais de SVG déposé, qui peut porter un script). Sans icône, l'onglet prend le logo,
// à défaut un carré de la couleur de la marque, dessiné ici.
import { one } from '@/lib/db';
import { marque, FICHIERS_MARQUE, type FichierMarque } from '@/lib/marque';

export const dynamic = 'force-dynamic';

const ENTETES = { 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff' };

async function lireFichier(cle: FichierMarque) {
  const f = await one<{ type: string; contenu: Buffer | Uint8Array }>(`select type, contenu from fichiers where cle = $1`, [cle]);
  return f && /^image\/(png|jpeg|webp)$/.test(f.type) ? f : null;
}

export async function GET(_: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const { fichier } = await params;
  if (!(FICHIERS_MARQUE as string[]).includes(fichier)) return new Response(null, { status: 404 });
  const f = (await lireFichier(fichier as FichierMarque)) ?? (fichier === 'icone' ? await lireFichier('logo') : null);
  if (f) return new Response(new Uint8Array(f.contenu), { headers: { 'Content-Type': f.type, ...ENTETES } });
  if (fichier !== 'icone') return new Response(null, { status: 404 });
  const couleur = /^#[0-9a-f]{6}$/i.test((await marque()).couleur) ? (await marque()).couleur : '#111111';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="${couleur}"/></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', ...ENTETES } });
}
