// Désinscription en un clic depuis la messagerie (en-tête List-Unsubscribe-Post) : POST seulement.
import { NextResponse } from 'next/server';
import { q } from '@/lib/db';

export async function POST(req: Request) {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (/^[A-Za-z0-9_-]{20,40}$/.test(t)) await q(`update users set email_notifications = false where unsubscribe_token = $1`, [t]);
  return new NextResponse(null, { status: 204 });
}
