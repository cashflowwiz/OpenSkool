// Les images des pages de tunnel, vues sans connexion. Seules celles déposées dans l'éditeur (funnel_images) sortent
// d'ici : celles envoyées depuis l'admin gardent leur propre route (/api/image), qui dit lesquelles se voient sans connexion.
import { one } from '@/lib/db';

const TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

export async function GET(_: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const m = (await params).fichier.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(webp|jpg|png)$/i);
  const r = m ? await one<{ contenu: Buffer | Uint8Array; type: string }>(
    `select i.contenu, i.type from images i join funnel_images f on f.image_id = i.id where i.id = $1`, [m[1]]) : null;
  if (!r || r.type !== TYPES[m![2].toLowerCase()]) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(r.contenu), {
    headers: {
      'Content-Type': r.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
