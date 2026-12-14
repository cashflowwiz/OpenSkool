import { redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { cheminSur } from '@/lib/securite';
import Logo from '@/components/Logo';
import FormConnexion from './FormConnexion';
import Pied from '@/components/Pied';
import { vente } from '@/lib/marque';

export const metadata = { title: 'Connexion' };

export default async function Connexion({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const suite = cheminSur(sp.suite, '/accueil');
  if (await utilisateurCourant()) redirect(suite);
  const v = await vente();
  const erreur = sp.erreur === 'lien' ? 'Ce lien a déjà servi ou a expiré. Demandez-en un nouveau : c\'est immédiat.' : undefined;
  return (
    <>
    <main className="connexion">
      <div className="carte boite">
        <Logo />
        <h1>Connexion</h1>
        <p className="muted" style={{ marginBottom: 22 }}>Sans mot de passe : vous recevez un lien par e-mail.</p>
        <FormConnexion suite={suite} erreurInitiale={erreur} />
        {v.active ? <a className="devenir-client" href="/">Devenir membre</a> : null}
      </div>
    </main>
    <Pied />
    </>
  );
}
