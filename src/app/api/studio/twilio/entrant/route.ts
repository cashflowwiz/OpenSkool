// Les SMS reçus : Twilio appelle cette adresse à chaque message. Sans signature valable, rien n'est lu.
import { recevoir } from '@/lib/studio/sms/reception';
import { lireAppel } from '@/lib/studio/sms/twilio';
import { esc } from '@/lib/studio/messages/rendu';

export async function POST(req: Request) {
  const appel = await lireAppel(req);
  if (!appel) return new Response('Invalid signature', { status: 403 });
  const reponse = await recevoir(appel.params);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${reponse ? `<Message>${esc(reponse)}</Message>` : ''}</Response>`, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
}
