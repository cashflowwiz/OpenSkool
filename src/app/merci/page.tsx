// La page de remerciement, où les moyens de paiement renvoient l'acheteur. Whop y renvoie aussi après une étape à la
// banque, avec status=failed ou canceled quand le paiement n'est pas passé.
import type { Metadata } from 'next';
import Link from 'next/link';
import Logo from '@/components/Logo';
import { marque, merci } from '@/lib/marque';

export const metadata: Metadata = { title: 'Merci', robots: { index: false, follow: false } };

export default async function Merci({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { status } = await searchParams;
  const rate = status === 'failed' || status === 'canceled';
  const [m, t] = await Promise.all([marque(), merci()]);
  return (
    <main className="vente">
      <div className="carte billet">
        <div className="billet-tete">
          <Logo />
          <h1>{rate ? 'Le paiement n’est pas passé.' : t.titre}</h1>
        </div>
        <div className="billet-corps">
          {rate ? (
            <>
              <p className="accroche">Rien n&apos;a été prélevé.</p>
              <Link href="/#paiement" className="btn primaire">Réessayer</Link>
            </>
          ) : <p className="accroche">{t.texte}</p>}
          {m.emailSupport ? <p className="question">Une question : <a href={`mailto:${m.emailSupport}`}>{m.emailSupport}</a></p> : null}
        </div>
      </div>
    </main>
  );
}
