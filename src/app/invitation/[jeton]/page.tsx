// La page d'un lien d'invitation : ce qu'il ouvre, puis l'adresse e-mail et le code (ou, connecté, un bouton).
import type { Metadata } from 'next';
import Logo from '@/components/Logo';
import Pied from '@/components/Pied';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormConnexion from '@/app/connexion/FormConnexion';
import { envoiPossible } from '@/lib/mail';
import { utilisateurCourant } from '@/lib/auth';
import { one } from '@/lib/db';
import { marque } from '@/lib/marque';
import { invitationDuJeton, etat } from '@/lib/invitations';
import { rejoindre } from './actions';

export const metadata: Metadata = { title: 'Invite', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PageInvitation({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  const [inv, m, u] = await Promise.all([invitationDuJeton(jeton), marque(), utilisateurCourant()]);
  const ouverte = inv && etat(inv) === 'ouverte';
  const deja = inv && u ? Boolean(await one(`select 1 from invitation_usages where invitation_id = $1 and user_id = $2`, [inv.id, u.id])) : false;
  const duree = inv?.duree_jours ? (inv.duree_jours === 365 ? 'for 1 year' : `for ${inv.duree_jours} days`) : null;
  return (
    <>
      <main className="connexion">
        <div className="carte boite">
          <Logo />
          {!inv || (!ouverte && !deja) ? (
            <>
              <h1>Invite expired</h1>
              <p className="muted" style={{ marginBottom: 18 }}>This invite link is no longer valid. Ask the person who sent it for a new one.</p>
              <a className="btn plein" href="/connexion">I already have an account</a>
            </>
          ) : (
            <>
              <h1>You&apos;re invited</h1>
              <p className="muted" style={{ marginBottom: 6 }}>
                Join <b>{m.nom}</b>: {inv.cible === 'espace:tout' ? 'all courses and the Community' : <>the course <b>{inv.titre}</b> and the Community</>}{duree ? `, ${duree}` : ''}.
              </p>
              {m.description ? <p className="small faint" style={{ marginBottom: 18 }}>{m.description}</p> : <div style={{ height: 12 }} />}
              {u ? (
                deja ? (
                  <a className="btn primaire lg plein" href="/accueil">Enter the members area</a>
                ) : (
                  <form action={rejoindre}>
                    <input type="hidden" name="jeton" value={jeton} />
                    <BoutonEnvoi className="btn primaire lg plein" enCours="One moment…">Join as {u.email}</BoutonEnvoi>
                  </form>
                )
              ) : (
                envoiPossible() ? <FormConnexion suite={`/invitation/${jeton}`} invitation={jeton} /> : <p className="message info">This site can&apos;t send emails yet, so it can&apos;t confirm your address. Try again later.</p>
              )}
            </>
          )}
        </div>
      </main>
      <Pied />
    </>
  );
}
