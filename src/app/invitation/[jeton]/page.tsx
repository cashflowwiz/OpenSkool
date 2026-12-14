// La page d'un lien d'invitation : ce qu'il ouvre, puis l'adresse e-mail et le code (ou, connecté, un bouton).
import type { Metadata } from 'next';
import Logo from '@/components/Logo';
import Pied from '@/components/Pied';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormConnexion from '@/app/connexion/FormConnexion';
import { utilisateurCourant } from '@/lib/auth';
import { one } from '@/lib/db';
import { marque } from '@/lib/marque';
import { invitationDuJeton, etat } from '@/lib/invitations';
import { rejoindre } from './actions';

export const metadata: Metadata = { title: 'Invitation', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PageInvitation({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  const [inv, m, u] = await Promise.all([invitationDuJeton(jeton), marque(), utilisateurCourant()]);
  const ouverte = inv && etat(inv) === 'ouverte';
  const deja = inv && u ? Boolean(await one(`select 1 from invitation_usages where invitation_id = $1 and user_id = $2`, [inv.id, u.id])) : false;
  const duree = inv?.duree_jours ? (inv.duree_jours === 365 ? 'pendant 1 an' : `pendant ${inv.duree_jours} jours`) : null;
  return (
    <>
      <main className="connexion">
        <div className="carte boite">
          <Logo />
          {!inv || (!ouverte && !deja) ? (
            <>
              <h1>Invitation expirée</h1>
              <p className="muted" style={{ marginBottom: 18 }}>Ce lien d&apos;invitation n&apos;est plus valable. Demandez-en un nouveau à la personne qui vous l&apos;a envoyé.</p>
              <a className="btn plein" href="/connexion">J&apos;ai déjà un compte</a>
            </>
          ) : (
            <>
              <h1>Vous êtes invité</h1>
              <p className="muted" style={{ marginBottom: 6 }}>
                Rejoignez <b>{m.nom}</b> : {inv.cible === 'espace:tout' ? 'toutes les formations et la Communauté' : <>la formation <b>{inv.titre}</b> et la Communauté</>}{duree ? `, ${duree}` : ''}.
              </p>
              {m.description ? <p className="small faint" style={{ marginBottom: 18 }}>{m.description}</p> : <div style={{ height: 12 }} />}
              {u ? (
                deja ? (
                  <a className="btn primaire lg plein" href="/accueil">Entrer dans l&apos;espace</a>
                ) : (
                  <form action={rejoindre}>
                    <input type="hidden" name="jeton" value={jeton} />
                    <BoutonEnvoi className="btn primaire lg plein" enCours="Un instant…">Rejoindre avec {u.email}</BoutonEnvoi>
                  </form>
                )
              ) : (
                <FormConnexion suite={`/invitation/${jeton}`} invitation={jeton} />
              )}
            </>
          )}
        </div>
      </main>
      <Pied />
    </>
  );
}
