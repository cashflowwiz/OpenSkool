// La désinscription en un clic depuis la messagerie (RFC 8058, en-tête List-Unsubscribe-Post) : seul le POST désinscrit.
// Ouverte dans un navigateur, ou par un robot, l'adresse mène à la page et à son bouton.
import { contactParJeton } from '@/lib/studio/contacts';
import { desinscrire } from '@/lib/studio/messages/suivi';
import { estUuid, lienPreferences } from '@/lib/studio/messages/liens';
import { preuve } from '../../preuve';

type Ctx = { params: Promise<{ jeton: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const c = await contactParJeton((await params).jeton);
  if (c) await desinscrire(c.id, new URL(req.url).searchParams.get('m'), await preuve('One-click unsubscribe', 'List-Unsubscribe=One-Click', '/e/u'));
  // La même réponse pour un jeton inconnu : cette adresse ne dit pas qui existe.
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: Request, { params }: Ctx) {
  const { jeton } = await params;
  if (!(await contactParJeton(jeton))) return new Response('This link is not valid.', { status: 404 });
  const m = new URL(req.url).searchParams.get('m');
  return new Response(null, { status: 302, headers: { Location: lienPreferences(jeton, estUuid(m) ? m : null), 'Cache-Control': 'no-store' } });
}
