// L'arrivée depuis le lien reçu par e-mail : un bouton, pour que l'aperçu d'une messagerie ne consomme pas le lien.
import Logo from '@/components/Logo';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { ouvrir } from '../actions';

export const metadata = { title: 'Affiliate space', referrer: 'no-referrer' };

export default async function Entrer({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  return (
    <main className="connexion"><div className="carte boite">
      <Logo />
      <h1>Your affiliate space</h1>
      <p className="muted" style={{ marginBottom: 22 }}>Your links, your sales and your payouts.</p>
      <form action={ouvrir}><input type="hidden" name="t" value={t ?? ''} /><BoutonEnvoi className="btn primaire lg plein">Open</BoutonEnvoi></form>
    </div></main>
  );
}
