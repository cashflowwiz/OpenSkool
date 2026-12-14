// La page où mène le bouton de l'e-mail. Le jeton n'est consommé qu'au clic sur « Me connecter » :
// les robots qui ouvrent les liens des e-mails pour les analyser ne le grillent pas.
import { lireLien } from '@/lib/auth';
import { cheminSur } from '@/lib/securite';
import Logo from '@/components/Logo';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { connecterParLien } from '../actions';
import Pied from '@/components/Pied';

export const metadata = { title: 'Connexion', referrer: 'no-referrer' };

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
            <h1>Bienvenue</h1>
            <p className="muted" style={{ marginBottom: 22 }}>Connexion en tant que <b>{valide.email}</b>.</p>
            <form action={connecterParLien}>
              <input type="hidden" name="t" value={sp.t} />
              <input type="hidden" name="suite" value={suite} />
              <BoutonEnvoi className="btn primaire lg plein" enCours="Connexion…">Me connecter</BoutonEnvoi>
            </form>
          </>
        ) : (
          <>
            <h1>Lien expiré</h1>
            <p className="muted" style={{ marginBottom: 22 }}>Ce lien a déjà servi ou n&apos;est plus valable. Demandez-en un nouveau : c&apos;est immédiat.</p>
            <a className="btn primaire lg plein" href="/connexion">Recevoir un nouveau lien</a>
          </>
        )}
      </div>
    </main>
    <Pied />
    </>
  );
}
