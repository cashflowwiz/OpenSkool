// La boîte de réception des SMS : un fil par contact qui nous a écrit.
import 'server-only';
import { q, one } from '../../db';

export interface Fil { id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; dernier: string; de_nous: boolean; quand: string; non_lus: number }
export interface MessageFil { id: string; de_nous: boolean; body: string; status: string | null; error: string | null; kind: string | null; at: string; hold_until: string | null }

export async function filsSms(limite = 200): Promise<Fil[]> {
  const r = await q<Fil>(
    `with lignes as (
       select contact_id, body, at, false as de_nous from messages_in where channel = 'sms' and contact_id is not null
       union all
       select contact_id, body, coalesce(sent_at, created_at), true from messages_out
         where channel = 'sms' and status <> 'skipped' and body is not null and contact_id in (select contact_id from messages_in where channel = 'sms')
     ), derniers as (select distinct on (contact_id) * from lignes order by contact_id, at desc)
     select c.id, c.first_name, c.last_name, c.email, c.phone, d.body as dernier, d.de_nous, d.at as quand,
       (select count(*) from messages_in i where i.contact_id = c.id and i.channel = 'sms' and i.read_at is null)::int as non_lus
     from derniers d join contacts c on c.id = d.contact_id where c.deleted_at is null order by d.at desc limit $1`, [limite]);
  return r.map((x) => ({ ...x, non_lus: Number(x.non_lus) }));
}

export async function messagesDuFil(contactId: string): Promise<MessageFil[]> {
  const r = await q<MessageFil>(
    `select * from (
       select id::text, false as de_nous, body, null as status, null as error, null as kind, at, null::timestamptz as hold_until from messages_in where contact_id = $1 and channel = 'sms'
       union all
       select id::text, true, coalesce(body, ''), status, error, kind, coalesce(sent_at, created_at), hold_until from messages_out where contact_id = $1 and channel = 'sms' and status <> 'skipped' and body is not null
     ) x order by at desc limit 300`, [contactId]);
  return r.reverse();
}

export async function nonLus(): Promise<number> {
  return Number((await one<{ n: number }>(`select count(distinct i.contact_id)::int as n from messages_in i join contacts c on c.id = i.contact_id where i.channel = 'sms' and i.read_at is null and c.deleted_at is null`))!.n);
}
export async function marquerLus(contactId: string): Promise<void> {
  await q(`update messages_in set read_at = now() where contact_id = $1 and channel = 'sms' and read_at is null`, [contactId]);
}
