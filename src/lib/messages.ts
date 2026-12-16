// Les messages privés entre membres, comme le chat de Skool. Seuls ceux qui ont accès à la Communauté (un accès à une
// formation, ou le formateur) s'écrivent ; personne d'autre, formateur compris, ne lit une conversation qui n'est pas la
// sienne. Les liens des membres y sont refusés, comme dans les commentaires.
import 'server-only';
import { q, one } from './db';
import { adminEmails } from './config';
import { ligneOuvre } from './paiements/acces';

export interface Correspondant { id: string; name: string | null; prenom: string | null; email: string; photo_maj: Date | null }
export interface ApercuConversation extends Correspondant {
  conversation: string; dernier_at: Date; dernier: string | null; dernier_de_moi: boolean; non_lus: number;
}
export interface MessagePrive { id: string; user_id: string; corps: string; created_at: Date }

// Un membre peut écrire et recevoir des messages privés s'il a accès à la Communauté.
export async function peutEchanger(userId: string): Promise<boolean> {
  return Boolean(await one(
    `select 1 from users u where u.id = $1 and (u.is_admin or u.email = any($2::text[]) or exists (
       select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
       where o.user_id = u.id and o.deleted_at is null and exists (select 1 from products p where ${ligneOuvre('i', 'p')})))`,
    [userId, [...adminEmails()]]));
}

export async function correspondant(id: string): Promise<Correspondant | null> {
  return one<Correspondant>(`select id, name, prenom, email, photo_maj from users where id = $1`, [id]);
}

// La conversation de deux membres, créée au premier message.
async function conversationDe(moi: string, autre: string, creer: boolean): Promise<string | null> {
  const r = await one<{ id: string }>(`select id from conversations where a = least($1::uuid, $2::uuid) and b = greatest($1::uuid, $2::uuid)`, [moi, autre]);
  if (r || !creer) return r?.id ?? null;
  const [c] = await q<{ id: string }>(
    `insert into conversations (a, b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))
     on conflict (a, b) do update set a = excluded.a returning id`, [moi, autre]);
  return c.id;
}

export async function conversations(moi: string): Promise<ApercuConversation[]> {
  return q<ApercuConversation>(
    `select c.id as conversation, c.dernier_at, u.id, u.name, u.prenom, u.email, u.photo_maj,
       (select m.corps from messages_prives m where m.conversation_id = c.id order by m.created_at desc limit 1) as dernier,
       coalesce((select m.user_id = $1 from messages_prives m where m.conversation_id = c.id order by m.created_at desc limit 1), false) as dernier_de_moi,
       (select count(*)::int from messages_prives m where m.conversation_id = c.id and m.user_id <> $1
          and m.created_at > coalesce(case when c.a = $1 then c.a_lu_at else c.b_lu_at end, '-infinity')) as non_lus
     from conversations c join users u on u.id = case when c.a = $1 then c.b else c.a end
     where (c.a = $1 or c.b = $1) and exists (select 1 from messages_prives m where m.conversation_id = c.id)
     order by c.dernier_at desc limit 200`, [moi]);
}

export async function nonLus(moi: string): Promise<number> {
  const r = await one<{ n: number }>(
    `select count(*)::int as n from messages_prives m join conversations c on c.id = m.conversation_id
     where (c.a = $1 or c.b = $1) and m.user_id <> $1
       and m.created_at > coalesce(case when c.a = $1 then c.a_lu_at else c.b_lu_at end, '-infinity')`, [moi]);
  return Number(r?.n ?? 0);
}

// Les messages échangés avec un membre (les 300 derniers), et la conversation marquée comme lue.
export async function fil(moi: string, autre: string): Promise<MessagePrive[]> {
  const c = await conversationDe(moi, autre, false);
  if (!c) return [];
  // Lu jusqu'au dernier message présent (sa date exacte, pas l'heure de lecture : rien d'arrivé entre-temps ne se perd).
  await q(`update conversations c set
             a_lu_at = case when c.a = $2 then coalesce((select max(created_at) from messages_prives where conversation_id = $1), c.a_lu_at) else c.a_lu_at end,
             b_lu_at = case when c.b = $2 then coalesce((select max(created_at) from messages_prives where conversation_id = $1), c.b_lu_at) else c.b_lu_at end
           where c.id = $1`, [c, moi]);
  const rows = await q<MessagePrive>(
    `select id, user_id, corps, created_at from messages_prives where conversation_id = $1 order by created_at desc limit 300`, [c]);
  return rows.reverse();
}

export async function ecrire(moi: string, autre: string, corps: string): Promise<void> {
  const c = (await conversationDe(moi, autre, true))!;
  // Chaque message est strictement plus récent que le précédent de la conversation : les non-lus se comptent par date
  // sans qu'une égalité d'horloge en cache un.
  // Écrire vaut lecture de ce qui précède. Tout se fait dans la base, pour garder la date à la microseconde.
  await q(
    `with m as (
       insert into messages_prives (conversation_id, user_id, corps, created_at)
       values ($1, $2, $3, greatest(clock_timestamp(), (select max(created_at) + interval '1 microsecond' from messages_prives where conversation_id = $1)))
       returning created_at)
     update conversations c set dernier_at = m.created_at,
       a_lu_at = case when c.a = $2 then m.created_at else c.a_lu_at end,
       b_lu_at = case when c.b = $2 then m.created_at else c.b_lu_at end
     from m where c.id = $1`, [c, moi, corps]);
}
