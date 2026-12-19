// L'exécutant des tâches différées, appelé par le planificateur de l'hébergeur (toutes les minutes) quand aucun
// processus ne tourne en continu. Protégé par CRON_SECRET (en-tête « Authorization: Bearer <secret> »).
import { NextResponse } from 'next/server';
import { passage } from '@/lib/studio/taches';
import { egaux } from '@/lib/securite';
import { EN_PROD } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function lancer(req: Request) {
  const pose = process.env.CRON_SECRET?.trim(), secret = pose?.includes('{') ? undefined : pose; // un modèle laissé tel quel n'est pas un secret
  const recu = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (secret ? !egaux(recu, secret) : EN_PROD) return new NextResponse('Not found', { status: 404 });
  const r = await passage(50_000);
  return NextResponse.json(r);
}

export const GET = lancer;
export const POST = lancer;
