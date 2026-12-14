// Ouvre une notification : la marque comme lue, puis mène à sa page (toujours une page de l'espace).
import { NextResponse } from 'next/server';
import { utilisateurCourant } from '@/lib/auth';
import { one } from '@/lib/db';
import { cheminSur } from '@/lib/securite';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = new URL(req.url);
  const u = await utilisateurCourant();
  if (!u) return NextResponse.redirect(new URL('/connexion?suite=/notifications', base));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.redirect(new URL('/notifications', base));
  const n = await one<{ url: string }>(`update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2 returning url`, [id, u.id]);
  return NextResponse.redirect(new URL(cheminSur(n?.url, '/notifications'), base));
}
