// La Communauté : des questions (discussions), leurs réponses et des pouces, réservées aux membres qui ont un accès
// (et au formateur). Le texte s'affiche tel quel, sans lien cliquable ; les liens externes des membres sont refusés.
import 'server-only';
import { q, one } from './db';
import type { Utilisateur } from './auth';
import { produitsAccessibles } from './contenu';
import { adminEmails } from './config';
import { ligneOuvre } from './paiements/acces';
export type { Lieu } from './profil';

export async function accesCommunaute(u: Utilisateur): Promise<boolean> {
  if (u.vraiAdmin) return true;
  return (await produitsAccessibles(u)).size > 0;
}

export interface Auteur { user_id: string; name: string | null; email: string; photo_maj: Date | null }
export interface Participant { id: string; name: string | null; email: string; photo_maj: Date | null }
export interface Discussion extends Auteur {
  id: string; titre: string; corps: string; epinglee: boolean; created_at: Date; activite_at: Date;
  reponses: number; votes: number; mon_vote: boolean; derniere_reponse: Date | null; participants: Participant[] | null;
  categorie: string | null; video_url: string | null; gif_url: string | null; statut: 'publiee' | 'en_attente' | 'refusee';
  vignette: string | null; sondage: boolean; sondage_apercu: { texte: string; voix: number }[] | null;
}
export interface Categorie { id: string; nom: string }
export interface Piece { id: string; nom: string; type: string; taille: number }
export interface OptionSondage { id: string; texte: string; voix: number; mien: boolean; votants: Participant[] | null }

export async function categories(): Promise<Categorie[]> {
  return q<Categorie>(`select id, nom from communaute_categories order by position, nom`);
}

// Ce qu'un membre voit : les publications validées, les siennes en attente, et tout pour le formateur.
const VISIBLE = `(d.statut = 'publiee' or d.user_id = $1 or $2::boolean)`;
const EXTRA = `c.nom as categorie, d.video_url, d.gif_url, d.statut,
       (select p.id::text from communaute_pieces p where p.discussion_id = d.id and p.type like 'image/%' order by p.position limit 1) as vignette,
       exists (select 1 from sondage_options o where o.discussion_id = d.id) as sondage,
       (select json_agg(json_build_object('texte', o.texte, 'voix', (select count(*)::int from sondage_votes v where v.option_id = o.id)) order by o.position)
          from sondage_options o where o.discussion_id = d.id) as sondage_apercu`;
export interface Reponse extends Auteur { id: string; corps: string; created_at: Date; votes: number; mon_vote: boolean }

const AUTEUR = `u.name, u.email, u.photo_maj`;
const VOTES = (cible: string) => `(select count(*)::int from communaute_votes v where v.cible = ${cible}) as votes,
  exists (select 1 from communaute_votes v where v.cible = ${cible} and v.user_id = $1) as mon_vote`;

export async function discussions(u: Utilisateur, categorie: string | null = null, limite = 100): Promise<Discussion[]> {
  return q<Discussion>(
    `select d.id, d.titre, d.corps, d.epinglee, d.created_at, d.activite_at, d.user_id, ${AUTEUR}, ${EXTRA},
       (select count(*)::int from discussion_reponses r where r.discussion_id = d.id and r.deleted_at is null and r.hidden_at is null) as reponses,
       (select max(r.created_at) from discussion_reponses r where r.discussion_id = d.id and r.deleted_at is null and r.hidden_at is null) as derniere_reponse,
       (select json_agg(json_build_object('id', x.id, 'name', x.name, 'email', x.email, 'photo_maj', x.photo_maj)) from (
          select pu.id, pu.name, pu.email, pu.photo_maj, max(r.created_at) as quand
          from discussion_reponses r join users pu on pu.id = r.user_id
          where r.discussion_id = d.id and r.deleted_at is null and r.hidden_at is null
          group by pu.id order by quand desc limit 5) x) as participants,
       ${VOTES('d.id')}
     from discussions d join users u on u.id = d.user_id left join communaute_categories c on c.id = d.categorie_id
     where d.deleted_at is null and d.hidden_at is null and d.statut <> 'refusee' and ${VISIBLE}
       and ($3::uuid is null or d.categorie_id = $3::uuid)
     order by (d.statut = 'en_attente' and $2::boolean) desc, d.epinglee desc, d.activite_at desc limit ${Math.min(200, Math.max(1, limite))}`,
    [u.id, u.admin, categorie]);
}

export async function discussion(u: Utilisateur, id: string): Promise<{ d: Discussion; reponses: Reponse[]; pieces: Piece[]; sondage: OptionSondage[] } | null> {
  const d = await one<Discussion>(
    `select d.id, d.titre, d.corps, d.epinglee, d.created_at, d.activite_at, d.user_id, ${AUTEUR}, ${EXTRA}, 0 as reponses, null as derniere_reponse, null as participants, ${VOTES('d.id')}
     from discussions d join users u on u.id = d.user_id left join communaute_categories c on c.id = d.categorie_id
     where d.id = $3 and d.deleted_at is null and d.hidden_at is null and ${VISIBLE}`, [u.id, u.admin, id]);
  if (!d) return null;
  const [reponses, pieces, sondage] = await Promise.all([
    q<Reponse>(
      `select r.id, r.corps, r.created_at, r.user_id, ${AUTEUR}, ${VOTES('r.id')}
       from discussion_reponses r join users u on u.id = r.user_id
       where r.discussion_id = $2 and r.deleted_at is null and r.hidden_at is null order by r.created_at`, [u.id, id]),
    q<Piece>(`select id, nom, type, taille from communaute_pieces where discussion_id = $1 order by position`, [id]),
    q<OptionSondage>(
      `select o.id, o.texte, (select count(*)::int from sondage_votes v where v.option_id = o.id) as voix,
         exists (select 1 from sondage_votes v where v.option_id = o.id and v.user_id = $2) as mien,
         (select json_agg(json_build_object('id', x.id, 'name', x.name, 'email', x.email, 'photo_maj', x.photo_maj)) from (
            select uu.id, uu.name, uu.email, uu.photo_maj from sondage_votes v join users uu on uu.id = v.user_id
            where v.option_id = o.id limit 3) x) as votants
       from sondage_options o where o.discussion_id = $1 order by o.position`, [id, u.id]),
  ]);
  return { d, reponses, pieces, sondage };
}

// Une pièce jointe, si son membre peut voir la publication qui la porte.
export async function pieceVisible(u: Utilisateur, id: string): Promise<{ nom: string; type: string; contenu: Buffer | Uint8Array } | null> {
  return one(
    `select p.nom, p.type, p.contenu from communaute_pieces p join discussions d on d.id = p.discussion_id
     where p.id = $3 and d.deleted_at is null and d.hidden_at is null and ${VISIBLE}`, [u.id, u.admin, id]);
}

// Les membres qui ont un accès ouvert, et ceux vus dans les cinq dernières minutes.
export async function chiffresCommunaute(): Promise<{ membres: number; enLigne: number }> {
  const [m] = await q<{ membres: number; en_ligne: number }>(
    `with membres as (
       select distinct o.user_id from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable
       where exists (select 1 from products p where ${ligneOuvre('i', 'p')}))
     select (select count(*)::int from membres) as membres,
            (select count(distinct user_id)::int from visites where fin > now() - interval '5 minutes') as en_ligne`);
  return { membres: Number(m?.membres ?? 0), enLigne: Number(m?.en_ligne ?? 0) };
}

// La carte de la communauté, à droite du fil comme chez Skool : couverture, nom, membres, en ligne, formateurs.
export async function carteCommunaute(): Promise<{ titre: string; couverture: string | null; membres: number; enLigne: number; admins: number; visages: Participant[] }> {
  const p = await one<{ title: string; cover_url: string | null }>(`select title, cover_url from products where published order by created_at limit 1`);
  const m = await chiffresCommunaute();
  const visages = await q<Participant>(
    `select u.id, u.name, u.email, u.photo_maj from users u
     where exists (select 1 from visites v where v.user_id = u.id)
     order by (select max(fin) from visites v where v.user_id = u.id) desc nulls last limit 8`);
  return { titre: p?.title ?? 'Community', couverture: p?.cover_url ?? null, membres: m.membres,
    enLigne: Math.max(1, m.enLigne), admins: adminEmails().size, visages };
}
