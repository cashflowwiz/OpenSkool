// L'état de livraison des SMS envoyés : Twilio appelle cette adresse à chaque changement.
import { estUuid } from '@/lib/studio/messages/liens';
import { noterStatut } from '@/lib/studio/sms/reception';
import { lireAppel } from '@/lib/studio/sms/twilio';

export async function POST(req: Request) {
  const appel = await lireAppel(req);
  if (!appel) return new Response('Invalid signature', { status: 403 });
  const m = appel.url.searchParams.get('m');
  await noterStatut(estUuid(m) ? m : null, appel.params);
  return new Response(null, { status: 204 });
}
