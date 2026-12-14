// La photo de profil d'un membre, servie à lui-même et aux membres qui ont accès à la Communauté (comme son profil,
// /membres/[id]). L'adresse porte ?v=<date> : elle change avec la photo.
import { utilisateurCourant } from '@/lib/auth';
import { one } from '@/lib/db';
import { accesCommunaute } from '@/lib/communaute';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await utilisateurCourant();
  const { id } = await params;
  if (!u || !UUID.test(id) || (id !== u.id && !(await accesCommunaute(u)))) return new Response(null, { status: 404 });
  const r = await one<{ photo: Buffer | Uint8Array | null }>(`select photo from users where id = $1`, [id]);
  if (!r?.photo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(r.photo), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" },
  });
}
