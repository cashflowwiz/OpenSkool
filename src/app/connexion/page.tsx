import { redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { cheminSur } from '@/lib/securite';
import Logo from '@/components/Logo';
import { envoiPossible } from '@/lib/mail';
import FormConnexion from './FormConnexion';
import FormCode from './FormCode';
import Pied from '@/components/Pied';
import { vente } from '@/lib/marque';

export const metadata = { title: 'Log in' };

export default async function Connexion({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const suite = cheminSur(sp.suite, '/accueil');
  if (await utilisateurCourant()) redirect(suite);
  const v = await vente();
  const erreur = sp.erreur === 'lien' ? 'This link has already been used or has expired. Request a new one, it only takes a second.' : undefined;
  return (
    <>
    <main className="connexion">
      <div className="carte boite">
        <Logo />
        <h1>Log in</h1>
        {envoiPossible() ? (
          <>
            <p className="muted" style={{ marginBottom: 22 }}>No password needed: we'll email you a link.</p>
            <FormConnexion suite={suite} erreurInitiale={erreur} />
          </>
        ) : (
          <>
            <p className="muted" style={{ marginBottom: 22 }}>This site can't send emails yet. Until it can, its owner logs in with the setup code.</p>
            <FormCode suite={suite} />
          </>
        )}
        {v.active ? <a className="devenir-client" href="/">Become a member</a> : null}
      </div>
    </main>
    <Pied />
    </>
  );
}
