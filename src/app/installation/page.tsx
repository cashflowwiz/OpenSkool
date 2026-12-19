// L'installation d'un site neuf, en quatre étapes : le compte du formateur, sa marque, ce que le site ouvre (avec ses
// formations de démonstration), puis son moyen de paiement. Toutes les pages y mènent tant qu'elle n'est pas finie.
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { utilisateurCourant } from '@/lib/auth';
import { formateurCree, installationFaite } from '@/lib/installation';
import { marque } from '@/lib/marque';
import { FOURNISSEURS } from '@/lib/paiements';
import { accueilAdmin, outils } from '@/lib/outils';
import Logo from '@/components/Logo';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Onglets from '@/components/Onglets';
import ChampsMarque from '@/components/ChampsMarque';
import ChoixOutils from '@/components/ChoixOutils';
import ReglagesPaiements from '@/components/ReglagesPaiements';
import { enregistrerMarque } from '@/app/admin/actions';
import { creerFormateur, poserContenu, finirInstallation } from './actions';

export const metadata: Metadata = { title: 'Setup', robots: { index: false, follow: false } };

const ETAPES = ['compte', 'marque', 'contenu', 'paiement'] as const;

export default async function Installation({ searchParams }: { searchParams: Promise<{ etape?: string; fournisseur?: string }> }) {
  await connection();
  if (await installationFaite()) redirect(await accueilAdmin());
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
          <h1>Setup in progress</h1>
          <p className="muted">The administrator account exists. Log in with its email address to finish setup.</p>
          <div style={{ marginTop: 20 }}><Link className="btn primaire" href="/connexion?suite=/installation">Log in</Link></div>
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
        <div className="etapes" aria-label={`Step ${n + 1} of ${ETAPES.length}`}>{ETAPES.map((e, i) => <span key={e} className={i <= n ? 'faite' : ''} />)}</div>

        {etape === 'compte' ? (
          <>
            <h1>Your account</h1>
            <p className="muted" style={{ marginBottom: 18 }}>The administrator account, which runs the whole site.</p>
            <FormAdmin action={creerFormateur} bouton="Create my account" enCours="Creating…">
              <label className="champ">
                <span>Setup code</span>
                <input className="input" name="code" required autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" style={{ textTransform: 'uppercase', letterSpacing: '.1em' }} />
                <small>Printed in the server log on first start, or the value of SETUP_TOKEN.</small>
              </label>
              <label className="champ"><span>Email address</span><input className="input" name="email" type="email" required autoComplete="email" /></label>
              <div className="grille-2">
                <label className="champ"><span>First name</span><input className="input" name="prenom" required maxLength={60} autoComplete="given-name" /></label>
                <label className="champ"><span>Last name</span><input className="input" name="nom" maxLength={60} autoComplete="family-name" /></label>
              </div>
            </FormAdmin>
          </>
        ) : null}

        {etape === 'marque' ? (
          <>
            <h1>Your brand</h1>
            <p className="muted" style={{ marginBottom: 18 }}>The name, logo and color your customers will see.</p>
            <FormAdmin action={enregistrerMarque} bouton="Continue">
              <input type="hidden" name="suite" value="/installation?etape=contenu" />
              <ChampsMarque m={m} partie="installation" />
            </FormAdmin>
          </>
        ) : null}

        {etape === 'contenu' ? (
          <>
            <h1>What do you want to start with?</h1>
            <p className="muted" style={{ marginBottom: 18 }}>You can change this later, in the settings.</p>
            <FormAdmin action={poserContenu} bouton="Continue">
              <ChoixOutils actuel={await outils()} label="What do you want to start with?" />
              <label className="case"><input type="checkbox" name="demo" defaultChecked /><span>Add two sample courses, to see what a course looks like</span></label>
            </FormAdmin>
          </>
        ) : null}

        {etape === 'paiement' ? (
          <>
            <h1>Your payment provider</h1>
            <p className="muted" style={{ marginBottom: 18 }}>Each payment creates the buyer's account and sends them their access. You can also set this up later.</p>
            <Onglets base="/installation" actif={four.id} onglets={FOURNISSEURS.map((f) => ({ id: f.id, label: f.nom }))} param="fournisseur" extra="etape=paiement" />
            <div className="admin-liste"><ReglagesPaiements seul={four.id} /></div>
            <form action={finirInstallation} style={{ marginTop: 22 }}>
              <BoutonEnvoi className="btn primaire">Finish setup</BoutonEnvoi>
            </form>
          </>
        ) : null}
      </div>
    </main>
  );
}
