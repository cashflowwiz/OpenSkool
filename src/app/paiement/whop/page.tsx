// La page où l'acheteur paie quand Whop encaisse : sa commande, puis le formulaire de carte de Whop. Sert aussi à
// confirmer un achat avec sa banque, à garder une carte (essai gratuit) et à changer celle d'un abonnement.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { siteUrl } from '@/lib/config';
import { ipDe, limiter } from '@/lib/securite';
import { montant } from '@/lib/studio/argent';
import { etatPageWhop, lirePageWhop } from '@/lib/studio/ventes/fournisseurs/whop';
import { compteWhop } from '@/lib/studio/ventes/fournisseurs/whop-api';
import { abonnementDuLien } from '@/lib/studio/ventes/recu';
import CadrePaiement from '@/components/studio/ventes/CadrePaiement';
import PayerWhop from '@/components/studio/ventes/PayerWhop';

export const metadata = { title: 'Payment' };
export const dynamic = 'force-dynamic';

export default async function PaiementWhop({ searchParams }: { searchParams: Promise<{ s?: string; t?: string }> }) {
  const { s, t } = await searchParams;
  const p = (await limiter(`page-whop-ip:${ipDe(await headers())}`, 90, 600)) ? await lirePageWhop(s) : null;
  const compte = p ? await compteWhop() : null;
  if (!p || !compte) return <CadrePaiement titre="This payment page has expired" sous="You haven’t been charged. Go back to the order form to start again." />;
  const retour = `/paiement/retour?session_id=${p.id}`;
  const e = await etatPageWhop(p).catch((err) => { console.error('[ventes whop]', (err as Error).message); return null; });
  if (!e) redirect(retour);

  const carteSeule = p.amount_cents === 0, total = montant(p.amount_cents, p.currency);
  const abonnement = p.subscription_id && t && (await abonnementDuLien(t)) === p.subscription_id ? `/paiement/abonnement?t=${encodeURIComponent(t)}` : null;
  const arriere = p.subscription_id ? abonnement : p.back_url.startsWith('/') && p.back_url !== '/' ? p.back_url : null;
  return (
    <CadrePaiement titre={p.subscription_id && carteSeule ? 'Update your card' : 'Payment'}>
      <div className="ve-cadre">
        <div className="ve-recap">
          {p.lines.map((l, i) => <div key={i}><span>{l.titre}</span>{p.subscription_id && carteSeule ? null : <span>{montant(l.montant_cents, p.currency)}</span>}</div>)}
          {p.subscription_id && carteSeule ? null : <div className="ve-total"><span>Today</span><span>{total}</span></div>}
        </div>
        <PayerWhop
          session={p.id} compte={compte.id} bacASable={compte.mode === 'test'} devise={p.currency.toLowerCase()} montant={p.amount_cents} email={p.email} nom={p.nom}
          pays={p.pays} codePostal={p.zip} retour={retour} retourAbsolu={siteUrl().startsWith('https://') ? `${siteUrl()}${retour}` : undefined} secret={e.secret}
          accord={p.mention} bouton={carteSeule ? 'Save my card' : `Pay ${total}`}
        />
      </div>
      {arriere ? <a className="ve-lien" href={arriere}>Go back</a> : null}
    </CadrePaiement>
  );
}
