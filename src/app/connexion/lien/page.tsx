// La page où mène le bouton de l'e-mail. Le jeton n'est consommé qu'au clic sur « Me connecter » :
// les robots qui ouvrent les liens des e-mails pour les analyser ne le grillent pas.
import { lireLien } from '@/lib/auth';
import { cheminSur } from '@/lib/securite';
import Logo from '@/components/Logo';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { connecterParLien } from '../actions';
import Pied from '@/components/Pied';

export const metadata = { title: 'Log in', referrer: 'no-referrer' };

export default async function Lien({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const valide = await lireLien(sp.t);
  const suite = cheminSur(sp.suite, '/accueil');
  return (
    <>
    <main className="connexion">
      <div className="carte boite">
        <Logo />
        {valide ? (
          <>
            <h1>Welcome</h1>
            <p className="muted" style={{ marginBottom: 22 }}>Logging in as <b>{valide.email}</b>.</p>
            <form action={connecterParLien}>
              <input type="hidden" name="t" value={sp.t} />
              <input type="hidden" name="suite" value={suite} />
              <BoutonEnvoi className="btn primaire lg plein" enCours="Logging in…">Log in</BoutonEnvoi>
            </form>
          </>
        ) : (
          <>
            <h1>Link expired</h1>
            <p className="muted" style={{ marginBottom: 22 }}>This link has already been used or is no longer valid. Request a new one, it only takes a second.</p>
            <a className="btn primaire lg plein" href="/connexion">Get a new link</a>
          </>
        )}
      </div>
    </main>
    <Pied />
    </>
  );
}
