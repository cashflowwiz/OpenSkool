// La photo du créateur, pour la page de vente publique : servie seulement quand cette page est en ligne et le montre.
import { one } from '@/lib/db';
import { vente } from '@/lib/marque';
import { createur } from '@/lib/presentation';

export async function GET() {
  const v = await vente();
  const c = v.active && v.montrerCreateur ? await createur() : null;
  const r = c ? await one<{ photo: Buffer | Uint8Array | null }>(`select photo from users where id = $1`, [c.id]) : null;
  if (!r?.photo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(r.photo), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" },
  });
}
