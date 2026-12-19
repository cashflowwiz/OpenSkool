// Ce que Twilio nous envoie : les SMS reçus et l'état des SMS envoyés. Les routes ont déjà vérifié la signature.
import 'server-only';
import { q, one } from '../../db';
import { marque } from '../../marque';
import { changerStatutSms, contactParId, enregistrerContact, type Contact, type PreuveAccord } from '../contacts';
import { emettre } from '../evenements';
import { lireMot, reponseAuMot, type Lecture } from './mots';
import { direErreur } from './twilio';

const E164 = /^\+[1-9]\d{6,14}$/;

// Un numéro peut être sur plusieurs fiches : un arrêt vaut pour toutes, une reprise pour celles qui avaient arrêté.
export async function changerPourNumero(c: Contact, statut: 'opted_in' | 'opted_out', p: PreuveAccord): Promise<void> {
  const fiches = await q<{ id: string }>(`select id from contacts where deleted_at is null and (id = $1 or phone = $2) and ($3 = 'opted_out' or sms_status = 'opted_out')`, [c.id, c.phone, statut]);
  for (const f of fiches) await changerStatutSms(f.id, statut, p);
}

// Enregistre un SMS reçu. Rend le texte à répondre, ou null. Rejoué avec le même identifiant, il ne fait rien.
export async function recevoir(p: URLSearchParams): Promise<string | null> {
  const sid = p.get('MessageSid') || p.get('SmsSid');
  const de = p.get('From') ?? '';
  if (!sid || await one(`select 1 from messages_in where provider_ref = $1`, [sid])) return null;
  const medias = Number(p.get('NumMedia')) || 0;
  const corps = [(p.get('Body') ?? '').slice(0, 5000), medias ? `[${medias} attachment${medias > 1 ? 's' : ''}]` : ''].filter(Boolean).join('\n');

  // Un numéro inconnu devient un contact, sans accord de marketing. Plusieurs fiches au même numéro : le fil va à celle
  // à qui on a écrit en dernier, et un STOP vaut pour toutes.
  let fiches: { id: string }[] = [];
  if (E164.test(de)) {
    fiches = await q<{ id: string }>(
      `select c.id from contacts c where c.phone = $1 and c.deleted_at is null
       order by (select max(m.created_at) from messages_out m where m.contact_id = c.id and m.channel = 'sms') desc nulls last, c.created_at`, [de]);
    if (!fiches.length) fiches = [(await enregistrerContact({ phone: de, source: 'sms' })).contact];
  }

  // OptOutType : Twilio a déjà reconnu le mot (Advanced Opt-Out) et déjà répondu.
  const type = p.get('OptOutType')?.toUpperCase();
  const lu: Lecture | null = type === 'STOP' || type === 'START' || type === 'HELP' ? { mot: type, parTwilio: true, langue: 'en' } : lireMot(p.get('Body') ?? '');
  if (lu && lu.mot !== 'HELP') {
    for (const f of fiches) await changerStatutSms(f.id, lu.mot === 'STOP' ? 'opted_out' : 'opted_in', { source: 'SMS', wording: `Texted "${corps.slice(0, 80)}"` });
  }

  const m = await one<{ id: string }>(`insert into messages_in (contact_id, channel, from_addr, body, provider_ref, read_at) values ($1, 'sms', $2, $3, $4, case when $5 then now() end)
    on conflict (provider_ref) do nothing returning id`, [fiches[0]?.id ?? null, de.slice(0, 40), corps, sid, Boolean(lu)]);
  if (!m) return null;
  if (!lu) { if (fiches[0]) await emettre(fiches[0].id, 'sms.received', { message_id: m.id, body: corps.slice(0, 1600) }); return null; }
  if (lu.parTwilio) return null;
  const mq = await marque();
  return reponseAuMot(lu, mq.nom, mq.emailSupport);
}

// L'état d'un SMS envoyé. Les états arrivent dans le désordre : un message livré ou échoué ne revient jamais en arrière.
export async function noterStatut(messageId: string | null, p: URLSearchParams): Promise<void> {
  const sid = p.get('MessageSid') || p.get('SmsSid'), etat = p.get('MessageStatus') || p.get('SmsStatus');
  if (!sid || !etat) return;
  const ou = messageId ? `id = $1 and channel = 'sms' and (provider_ref is null or provider_ref = $2)` : `provider_ref = $2 and $1::text is null`;
  const args = [messageId, sid];
  if (etat === 'sent') await q(`update messages_out set status = 'sent', provider_ref = $2, sent_at = coalesce(sent_at, now()) where ${ou} and status = 'queued'`, args);
  if (etat === 'delivered' || etat === 'read') await q(`update messages_out set status = 'delivered', provider_ref = $2, sent_at = coalesce(sent_at, now()), error = null where ${ou} and status in ('queued','sent')`, args);
  if (etat === 'failed' || etat === 'undelivered') {
    const code = p.get('ErrorCode');
    const m = await one<{ contact_id: string | null }>(`update messages_out set status = 'failed', provider_ref = $2, error = $3, retry_at = null where ${ou} and status in ('queued','sent') returning contact_id`, [...args, direErreur(code)]);
    if (m?.contact_id && code === '21610' && await contactParId(m.contact_id)) await changerStatutSms(m.contact_id, 'opted_out', { source: 'Twilio' });
  }
}
