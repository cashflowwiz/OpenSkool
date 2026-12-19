// Les ouvertures, les clics et les désinscriptions. Chaque ouverture ne compte qu'une fois par message, chaque clic une
// fois par message et par lien : c'est aussi ce qui évite de relancer une automatisation à chaque relecture.
import 'server-only';
import { q, one } from '../../db';
import { empreinte } from '../../securite';
import { emettre } from '../evenements';
import { changerStatutEmail, type PreuveAccord } from '../contacts';
import { estUuid } from './liens';

type Message = { contact_id: string | null; ref_id: string | null; kind: string };

export async function noterOuverture(messageId: string): Promise<void> {
  const m = await one<Message>(`update messages_out set opened_at = now() where id = $1 and channel = 'email' and opened_at is null returning contact_id, ref_id, kind`, [messageId]);
  if (m?.contact_id) await emettre(m.contact_id, 'email.opened', { message_id: messageId, ref_id: m.ref_id, kind: m.kind });
}

export async function noterClic(messageId: string, url: string): Promise<void> {
  const m = await one<Message>(`select contact_id, ref_id, kind from messages_out where id = $1 and channel = 'email'`, [messageId]);
  if (!m) return;
  // Un clic vaut une ouverture : beaucoup de messageries bloquent le pixel.
  await noterOuverture(messageId);
  const neuf = await one(`insert into message_clicks (message_id, url_hash, url) values ($1, $2, $3) on conflict do nothing returning message_id`, [messageId, empreinte(url), url.slice(0, 2000)]);
  if (!neuf) return;
  await q(`update messages_out set clicked_at = coalesce(clicked_at, now()) where id = $1`, [messageId]);
  if (m.contact_id) await emettre(m.contact_id, 'email.clicked', { message_id: messageId, ref_id: m.ref_id, kind: m.kind, url: url.slice(0, 2000) });
}

// Désinscrit des e-mails de marketing. Le message d'où vient la demande la porte dans ses chiffres.
export async function desinscrire(contactId: string, messageId: unknown, preuve: PreuveAccord): Promise<void> {
  const avant = await one<{ email_status: string }>(`select email_status from contacts where id = $1`, [contactId]);
  if (!avant || !['active', 'unconfirmed'].includes(avant.email_status)) return;
  if (estUuid(messageId)) await q(`update messages_out set unsubscribed_at = coalesce(unsubscribed_at, now()) where id = $1 and contact_id = $2`, [messageId, contactId]);
  await changerStatutEmail(contactId, 'unsubscribed', preuve);
}

export interface Chiffres { prevus: number; envoyes: number; ouverts: number; clics: number; desinscrits: number; echecs: number; nonEnvoyes: number; enAttente: number; retenus: number; remis: number; segments: number }

// Les chiffres d'un envoi ou d'une étape, par ref_id.
export async function chiffres(refs: string[]): Promise<Map<string, Chiffres>> {
  const m = new Map<string, Chiffres>();
  if (!refs.length) return m;
  const rows = await q<Record<keyof Chiffres | 'ref_id', string>>(
    `select ref_id, count(*)::int as prevus,
       (count(*) filter (where status in ('sent','delivered')))::int as envoyes,
       (count(*) filter (where opened_at is not null))::int as ouverts,
       (count(*) filter (where clicked_at is not null))::int as clics,
       (count(*) filter (where unsubscribed_at is not null))::int as desinscrits,
       (count(*) filter (where status = 'failed'))::int as echecs,
       (count(*) filter (where status = 'skipped'))::int as "nonEnvoyes",
       (count(*) filter (where status = 'queued'))::int as "enAttente",
       (count(*) filter (where status = 'queued' and hold_until > now()))::int as retenus,
       (count(*) filter (where status = 'delivered'))::int as remis,
       coalesce(sum(segments) filter (where status in ('sent','delivered')), 0)::int as segments
     from messages_out where ref_id = any($1::uuid[]) group by ref_id`, [refs]);
  for (const r of rows) m.set(r.ref_id, {
    prevus: Number(r.prevus), envoyes: Number(r.envoyes), ouverts: Number(r.ouverts), clics: Number(r.clics), desinscrits: Number(r.desinscrits),
    echecs: Number(r.echecs), nonEnvoyes: Number(r.nonEnvoyes), enAttente: Number(r.enAttente), retenus: Number(r.retenus), remis: Number(r.remis), segments: Number(r.segments),
  });
  return m;
}
export const ZERO: Chiffres = { prevus: 0, envoyes: 0, ouverts: 0, clics: 0, desinscrits: 0, echecs: 0, nonEnvoyes: 0, enAttente: 0, retenus: 0, remis: 0, segments: 0 };

export async function clicsParLien(refId: string): Promise<{ url: string; personnes: number }[]> {
  const r = await q<{ url: string; personnes: number }>(
    `select min(k.url) as url, count(distinct m.contact_id)::int as personnes from message_clicks k join messages_out m on m.id = k.message_id
     where m.ref_id = $1 group by k.url_hash order by 2 desc, 1 limit 50`, [refId]);
  return r.map((x) => ({ url: x.url, personnes: Number(x.personnes) }));
}
