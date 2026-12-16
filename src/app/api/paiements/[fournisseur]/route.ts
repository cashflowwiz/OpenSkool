// L'adresse des événements de chaque moyen de paiement (/api/paiements/whop, /api/paiements/stripe). Les fournisseurs
// renvoient un événement pendant plusieurs jours tant qu'ils n'ont pas de réponse 2xx : une erreur interne répond 500
// pour qu'ils réessaient.
import { fournisseur } from '@/lib/paiements';
import { limiter, ipDe } from '@/lib/securite';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ fournisseur: string }> }) {
  const f = fournisseur((await params).fournisseur);
  if (!f) return Response.json({ erreur: 'unknown' }, { status: 404 });
  if (!(await limiter(`paiement:${f.id}:${ipDe(req.headers)}`, 300, 60))) return Response.json({ erreur: 'too many requests' }, { status: 429 });
  try {
    const r = await f.recevoir(req);
    return Response.json(r.corps, { status: r.statut });
  } catch (e) {
    console.error(`[paiement ${f.id}]`, (e as Error).message);
    return Response.json({ erreur: 'internal error' }, { status: 500 });
  }
}
