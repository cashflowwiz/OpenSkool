// Un site sans service d'envoi n'écrit à personne : ni code de connexion, ni reçu. Ce qu'il lui manque, et où le régler.
import 'server-only';
import { headers } from 'next/headers';
import { siteUrl } from './config';
import { DEPART } from './edition';
import { envoiPossible } from './mail';

const TOUT = DEPART === 'tout';

export async function emailsManquants(): Promise<{ texte: string; bouton: string; href: string } | null> {
  if (envoiPossible()) return null;
  const notice = { bouton: 'See how', href: `https://github.com/cashflowwiz/${TOUT ? 'OpenFunnel' : 'OpenSkool'}#readme` };
  const projet = process.env.EO_PROJECT?.trim();
  if (!projet || projet.includes('{')) return { texte: 'Set an email service on your host: until then, no login code or receipt leaves your site.', ...notice };
  // ExtraOrbital mène les visiteurs au domaine principal dès qu'il répond. Le site, lui, n'apprend sa nouvelle adresse et
  // ne reçoit son service d'envoi qu'à sa prochaine mise en ligne : depuis la page de lancement s'il en vient (elle pose
  // SETUP_TOKEN), sinon au terminal.
  const ici = (await headers()).get('host');
  if (ici && ici !== new URL(siteUrl()).host) {
    if (!process.env.SETUP_TOKEN?.trim()) return { texte: 'Your domain is connected. Deploy your site once more, and its emails start.', ...notice };
    return { texte: 'Your domain is connected. Update your site, and its emails start.', bouton: 'Update', href: `https://openfunnel.org/launch${TOUT ? '' : '/openskool'}#update` };
  }
  return { texte: 'Connect your domain in ExtraOrbital and make it the primary one. Until then, no login code or receipt leaves your site.', bouton: 'Connect', href: `https://extraorbital.dev/projects/${encodeURIComponent(projet)}?tab=domains` };
}
