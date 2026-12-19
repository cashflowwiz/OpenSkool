// Le retour depuis une page de paiement. L'adresse ne prouve rien : l'état se relit chez le prestataire, puis l'acheteur
// continue. Le webhook fait le même travail de son côté ; le premier arrivé écrit, l'autre ne change rien.
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ipDe, limiter } from '@/lib/securite';
import { finaliserSession, type Finalisation } from '@/lib/studio/ventes/caisse';
import { allerApres } from '@/lib/studio/ventes/parcours';
import { lienAbonnement } from '@/lib/studio/ventes/recu';
import CadrePaiement from '@/components/studio/ventes/CadrePaiement';

export const metadata = { title: 'Your payment' };
export const dynamic = 'force-dynamic';

export default async function Retour({ searchParams }: { searchParams: Promise<{ session_id?: string; n?: string }> }) {
  const sp = await searchParams;
  const session = typeof sp.session_id === 'string' ? sp.session_id : '';
  const tour = Math.min(60, Math.max(0, Number(sp.n) || 0));
  let r: Finalisation = { etat: 'inconnue' };
  let suite: string | null = null;
  if (await limiter(`retour-ip:${ipDe(await headers())}`, 90, 600)) {
    try {
      r = await finaliserSession(session);
      if (r.etat === 'payee' && r.abonnementId) { const u = new URL(await lienAbonnement(r.abonnementId)); suite = `${u.pathname}${u.search}&carte=ok`; }
      else if (r.etat === 'payee') suite = await allerApres(r.saleId!, r.etapeId ?? null, r.ligneId ? 'yes' : undefined);
    } catch (e) {
      console.error('[ventes]', (e as Error).message);
      r = { etat: 'en_cours' };
    }
  } else r = { etat: 'en_cours' };
  if (suite) redirect(suite);
  if (r.etat === 'ouverte' && r.url) {
    return <CadrePaiement titre="Your payment isn’t finished" sous="You haven’t been charged."><div className="ve-gestes"><a className="ve-btn" href={r.url}>Back to the payment page</a></div></CadrePaiement>;
  }
  if (r.etat === 'en_cours') {
    const encore = `/paiement/retour?session_id=${encodeURIComponent(session)}&n=${tour + 1}`;
    return (
      <CadrePaiement titre="We’re confirming your payment" sous="This takes a few seconds. Your receipt will arrive by email.">
        {tour < 20 ? <meta httpEquiv="refresh" content={`4;url=${encore}`} /> : null}
        <div className="ve-gestes"><Link className="ve-btn doux" href={encore}>Check again</Link></div>
      </CadrePaiement>
    );
  }
  return <CadrePaiement titre="This payment page has expired" sous="You haven’t been charged. Go back to the order form to start again." />;
}
