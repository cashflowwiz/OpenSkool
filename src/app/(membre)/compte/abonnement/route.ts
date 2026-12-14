// « Gérer l'abonnement » pour un achat Stripe : ouvre le portail client de Stripe, seulement pour une commande du membre.
import { redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { lienPortail } from '@/lib/paiements/stripe';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await utilisateurCourant();
  if (!u) redirect('/connexion?suite=/compte');
  const commande = new URL(req.url).searchParams.get('commande') ?? '';
  let url: string | null = null;
  try { url = /^st_[A-Za-z0-9_]{3,90}$/.test(commande) ? await lienPortail(commande, u.id) : null; } catch (e) { console.error('[portail stripe]', (e as Error).message); }
  redirect(url ?? '/compte?onglet=achats');
}
