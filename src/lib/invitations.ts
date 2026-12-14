// Les liens d'invitation. Ce qu'un lien donne, fixé par le formateur à sa création :
//   - ce qu'il ouvre : tout l'espace (formations présentes et à venir) ou une seule formation ; la Communauté vient
//     avec, comme pour tout accès ;
//   - pour combien de temps : sans fin, ou un nombre de jours, après quoi l'accès se ferme tout seul ;
//   - à combien de personnes : sans limite, ou un nombre de places ;
//   - jusqu'à quand le lien marche : sans fin, ou une date.
// Ce qu'un lien ne donne jamais : les droits d'administrateur, un paiement ou un revenu (l'accès est offert, il ne
// compte ni dans le MRR ni dans le churn), l'entrée sans e-mail vérifié. Le lien seul ne connecte personne : la
// personne reçoit le code de connexion habituel, et l'accès ne s'ouvre qu'une fois connectée.
// Arrêter un lien empêche toute nouvelle entrée ; « retirer les accès » ferme aussi ceux déjà ouverts par lui.
import 'server-only';
import { q, one } from './db';
import { jeton, empreinte } from './securite';
import { chiffrer, dechiffrer } from './reglages';
import { siteUrl } from './config';
import { offrirAcces } from './paiements/commandes';
import { REF_TOUT } from './paiements/acces';

export interface Invitation {
  id: string; nom: string; cible: string; titre: string; duree_jours: number | null; places: number | null;
  utilisations: number; expire_le: Date | null; actif: boolean; created_at: Date;
}
export type EtatInvitation = 'ouverte' | 'arretee' | 'expiree' | 'complete';

export const FORME_JETON = /^[A-Za-z0-9_-]{40,60}$/;

export function etat(i: Invitation): EtatInvitation {
  if (!i.actif) return 'arretee';
  if (i.expire_le && new Date(i.expire_le) <= new Date()) return 'expiree';
  if (i.places !== null && i.utilisations >= i.places) return 'complete';
  return 'ouverte';
}

export async function creerInvitation(o: { nom: string; cible: string; titre: string; dureeJours: number | null; places: number | null; expireLe: Date | null; par: string }): Promise<string> {
  const j = jeton();
  await q(`insert into invitations (nom, jeton_hash, jeton_chiffre, cible, titre, duree_jours, places, expire_le, cree_par)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [o.nom, empreinte(`invitation:${j}`), chiffrer(j), o.cible, o.titre, o.dureeJours, o.places, o.expireLe, o.par]);
  return j;
}

export async function listeInvitations(): Promise<(Invitation & { lien: string | null })[]> {
  const r = await q<Invitation & { jeton_chiffre: string }>(`select * from invitations order by created_at desc`);
  return r.map(({ jeton_chiffre, ...i }) => {
    const j = dechiffrer(jeton_chiffre);
    return { ...i, utilisations: Number(i.utilisations), lien: j ? `${siteUrl()}/invitation/${j}` : null };
  });
}

export async function invitationDuJeton(j: unknown): Promise<Invitation | null> {
  if (typeof j !== 'string' || !FORME_JETON.test(j)) return null;
  const i = await one<Invitation>(`select id, nom, cible, titre, duree_jours, places, utilisations, expire_le, actif, created_at from invitations where jeton_hash = $1`, [empreinte(`invitation:${j}`)]);
  return i ? { ...i, utilisations: Number(i.utilisations) } : null;
}

// Fait entrer un membre connecté par une invitation. Une place se prend en une seule requête, pour que des entrées
// simultanées ne dépassent pas le nombre de places.
export async function accepterInvitation(i: Invitation, user: { id: string; email: string }): Promise<'ok' | 'deja' | EtatInvitation> {
  const deja = await one(`select 1 from invitation_usages where invitation_id = $1 and user_id = $2`, [i.id, user.id]);
  if (deja) return 'deja';
  const place = await one(
    `update invitations set utilisations = utilisations + 1
     where id = $1 and actif and (expire_le is null or expire_le > now()) and (places is null or utilisations < places)
     returning id`, [i.id]);
  if (!place) return etat({ ...i, ...(await one<Invitation>(`select * from invitations where id = $1`, [i.id])) });
  const pris = await one(`insert into invitation_usages (invitation_id, user_id) values ($1, $2) on conflict do nothing returning user_id`, [i.id, user.id]);
  if (!pris) { await q(`update invitations set utilisations = utilisations - 1 where id = $1`, [i.id]); return 'deja'; }
  const commande = `in_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const r = await offrirAcces(user.email, i.cible === REF_TOUT || i.cible.startsWith('formation:') ? i.cible : REF_TOUT, i.titre, commande);
  if (!r.gardee) { await q(`delete from invitation_usages where invitation_id = $1 and user_id = $2`, [i.id, user.id]); await q(`update invitations set utilisations = utilisations - 1 where id = $1`, [i.id]); return 'arretee'; }
  if (i.duree_jours) await q(`update orders set expires_at = now() + make_interval(days => $2) where uuid = $1`, [commande, i.duree_jours]);
  await q(`update invitation_usages set order_uuid = $3 where invitation_id = $1 and user_id = $2`, [i.id, user.id, commande]);
  return 'ok';
}

// Arrête un lien ; avec « retirer », ferme aussi les accès qu'il a ouverts.
export async function arreterInvitation(id: string, retirer: boolean): Promise<void> {
  await q(`update invitations set actif = false where id = $1`, [id]);
  if (!retirer) return;
  await q(`update order_items set is_fulfillable = false
           where order_uuid in (select order_uuid from invitation_usages where invitation_id = $1 and order_uuid is not null)`, [id]);
  await q(`update orders set access_revoked_at = coalesce(access_revoked_at, now())
           where uuid in (select order_uuid from invitation_usages where invitation_id = $1 and order_uuid is not null)`, [id]);
}

export async function reprendreInvitation(id: string): Promise<void> {
  await q(`update invitations set actif = true where id = $1`, [id]);
}

// Ferme les accès offerts pour un temps dont la date est passée. Lancé au plus une fois par minute, à la lecture
// de la session (src/lib/auth.ts) : aucune tâche planifiée n'est nécessaire.
// La fermeture des accès échus est commune aux invitations et aux abonnés qui partent : src/lib/acces-echus.ts.
export { fermerAccesEchus } from './acces-echus';
