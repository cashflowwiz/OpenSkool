// Une image envoyée depuis l'admin (couverture, fond d'encart, image d'une offre), servie aux membres connectés, et à tous
// quand la page de vente en ligne la montre, ou quand c'est celle d'une offre : un bon de commande se lit sans compte.
// Son identifiant change à chaque envoi : elle se garde donc un an en cache.
import { utilisateurCourant } from '@/lib/auth';
import { one } from '@/lib/db';
import { imagePublique } from '@/lib/presentation';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await utilisateurCourant();
  const { id } = await params;
  if (!UUID.test(id) || (!u && !(await imagePublique(id.toLowerCase())))) return new Response(null, { status: 404 });
  const r = await one<{ contenu: Buffer | Uint8Array; type: string }>(`select contenu, type from images where id = $1`, [id]);
  if (!r || !TYPES.has(r.type)) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(r.contenu), {
    headers: {
      'Content-Type': r.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
