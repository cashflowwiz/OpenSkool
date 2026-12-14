// L'installation d'un site neuf, en quatre étapes : le compte du formateur, sa marque, ses formations de
// démonstration, puis son moyen de paiement. Toutes les pages y mènent tant qu'elle n'est pas finie.
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { utilisateurCourant } from '@/lib/auth';
import { formateurCree, installationFaite } from '@/lib/installation';
import { marque } from '@/lib/marque';
import { FOURNISSEURS } from '@/lib/paiements';
import Logo from '@/components/Logo';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Onglets from '@/components/Onglets';
import ChampsMarque from '@/components/ChampsMarque';
import ReglagesPaiements from '@/components/ReglagesPaiements';
import { enregistrerMarque } from '@/app/admin/actions';
import { creerFormateur, poserContenu, finirInstallation } from './actions';

export const metadata: Metadata = { title: 'Installation', robots: { index: false, follow: false } };

const ETAPES = ['compte', 'marque', 'contenu', 'paiement'] as const;

export default async function Installation({ searchParams }: { searchParams: Promise<{ etape?: string; fournisseur?: string }> }) {
  await connection();
  if (await installationFaite()) redirect('/admin');
  const sp = await searchParams;
  const cree = await formateurCree();
  const u = await utilisateurCourant();
  const etape = !cree ? 'compte' : (ETAPES as readonly string[]).includes(sp.etape ?? '') && sp.etape !== 'compte' ? sp.etape! : 'marque';
  const n = ETAPES.indexOf(etape as (typeof ETAPES)[number]);

  if (cree && !u?.vraiAdmin) {
    return (
      <main className="installation">
        <div className="carte boite">
          <Logo />
          <h1>Installation en cours</h1>
          <p className="muted">Le compte du formateur existe. Connectez-vous avec son adresse pour finir l&apos;installation.</p>
          <div style={{ marginTop: 20 }}><Link className="btn primaire" href="/connexion?suite=/installation">Me connecter</Link></div>
        </div>
      </main>
    );
  }

  const m = await marque();
  const four = FOURNISSEURS.find((f) => f.id === sp.fournisseur) ?? FOURNISSEURS[0];
  return (
    <main className="installation">
      <div className="carte boite">
        <Logo />
        <div className="etapes" aria-label={`Étape ${n + 1} sur ${ETAPES.length}`}>{ETAPES.map((e, i) => <span key={e} className={i <= n ? 'faite' : ''} />)}</div>

        {etape === 'compte' ? (
          <>
            <h1>Votre compte</h1>
            <p className="muted" style={{ marginBottom: 18 }}>Le compte du formateur, qui administre l&apos;espace.</p>
            <FormAdmin action={creerFormateur} bouton="Créer mon compte" enCours="Création…">
              <label className="champ">
                <span>Code d&apos;installation</span>
                <input className="input" name="code" required autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" style={{ textTransform: 'uppercase', letterSpacing: '.1em' }} />
                <small>Écrit dans le journal du serveur au premier démarrage, ou la valeur de SETUP_TOKEN.</small>
              </label>
              <label className="champ"><span>Adresse e-mail</span><input className="input" name="email" type="email" required autoComplete="email" /></label>
              <div className="grille-2">
                <label className="champ"><span>Prénom</span><input className="input" name="prenom" required maxLength={60} autoComplete="given-name" /></label>
                <label className="champ"><span>Nom</span><input className="input" name="nom" maxLength={60} autoComplete="family-name" /></label>
              </div>
            </FormAdmin>
          </>
        ) : null}

        {etape === 'marque' ? (
          <>
            <h1>Votre marque</h1>
            <p className="muted" style={{ marginBottom: 18 }}>Le nom, le logo et la couleur que verront vos membres.</p>
            <FormAdmin action={enregistrerMarque} bouton="Continuer">
              <input type="hidden" name="suite" value="/installation?etape=contenu" />
              <ChampsMarque m={m} partie="installation" />
            </FormAdmin>
          </>
        ) : null}

        {etape === 'contenu' ? (
          <>
            <h1>Vos formations</h1>
            <p className="muted" style={{ marginBottom: 18 }}>Deux formations d&apos;exemple montrent la forme d&apos;un cours. Vous les modifierez ou les supprimerez dans l&apos;admin.</p>
            <FormAdmin action={poserContenu} bouton="Continuer">
              <label className="case"><input type="checkbox" name="demo" defaultChecked /><span>Ajouter deux formations de démonstration</span></label>
            </FormAdmin>
          </>
        ) : null}

        {etape === 'paiement' ? (
          <>
            <h1>Votre moyen de paiement</h1>
            <p className="muted" style={{ marginBottom: 18 }}>Chaque paiement crée le compte de l&apos;acheteur et lui envoie son accès. Vous pourrez aussi le faire plus tard, dans l&apos;admin.</p>
            <Onglets base="/installation" actif={four.id} onglets={FOURNISSEURS.map((f) => ({ id: f.id, label: f.nom }))} param="fournisseur" extra="etape=paiement" />
            <div className="admin-liste"><ReglagesPaiements seul={four.id} /></div>
            <form action={finirInstallation} style={{ marginTop: 22 }}>
              <BoutonEnvoi className="btn primaire">Terminer l&apos;installation</BoutonEnvoi>
            </form>
          </>
        ) : null}
      </div>
    </main>
  );
}
