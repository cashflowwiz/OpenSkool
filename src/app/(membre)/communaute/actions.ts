'use server';
// Les actions de la Communauté. Chacune revérifie la session, l'accès et le prénom ; les liens externes des membres
// sont refusés comme dans les commentaires.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, one } from '@/lib/db';
import { exigerUtilisateur, type Utilisateur } from '@/lib/auth';
import { accesCommunaute } from '@/lib/communaute';
import { contientLien, limiter } from '@/lib/securite';
import { notifier } from '@/lib/notifications';
import { adminEmails } from '@/lib/config';
import { lireVideo } from '@/lib/video';
import { lireGif, lirePieces, lireSondage } from '@/lib/publication';

export interface EtatCommunaute { ok?: boolean; erreur?: string; n?: number }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: FormDataEntryValue | null) => (typeof v === 'string' && UUID.test(v) ? v : null);
const propre = (v: FormDataEntryValue | null) => String(v ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// liensPermis : une publication peut porter des liens (elle passe alors en validation) ; un commentaire, non.
async function verifier(u: Utilisateur, texte: string, liensPermis = false): Promise<string | null> {
  if (!(await accesCommunaute(u))) return 'La Communauté est réservée aux membres.';
  if (!u.prenom) return 'Ajoutez votre prénom dans Mon compte, onglet Profil, pour écrire dans la Communauté.';
  if (!liensPermis && !u.vraiAdmin && contientLien(texte)) return 'Les liens ne sont pas autorisés dans les commentaires.';
  if (!u.vraiAdmin && !(await limiter(`communaute:${u.id}`, 10, 600))) return 'Vous écrivez beaucoup en peu de temps. Réessayez dans quelques minutes.';
  return null;
}

export async function publierDiscussion(etat: EtatCommunaute, f: FormData): Promise<EtatCommunaute> {
  const u = await exigerUtilisateur();
  const titre = propre(f.get('titre')).replace(/\s+/g, ' ');
  const corps = propre(f.get('corps'));
  if (!titre) return { erreur: 'Donnez un titre à votre publication.' };
  if (titre.length > 160) return { erreur: 'Le titre dépasse 160 caractères.' };
  if (corps.length > 5000) return { erreur: 'Le texte dépasse 5 000 caractères.' };
  const refus = await verifier(u, `${titre}\n${corps}`, true);
  if (refus) return { erreur: refus };
  const categorie = id(f.get('categorie'));
  if (!categorie || !(await one(`select 1 from communaute_categories where id = $1`, [categorie]))) return { erreur: 'Choisissez une catégorie.' };
  const videoBrute = String(f.get('video') ?? '').trim();
  const video = videoBrute ? (lireVideo(videoBrute) ? videoBrute.slice(0, 300) : null) : null;
  if (videoBrute && !video) return { erreur: 'Cette vidéo n\u2019est pas reconnue : collez un lien YouTube ou Vimeo.' };
  const gif = lireGif(f.get('gif'));
  const pieces = await lirePieces(f);
  if (typeof pieces === 'string') return { erreur: pieces };
  const sondage = lireSondage(f);
  if (typeof sondage === 'string') return { erreur: sondage };

  // Un lien, une vidéo ou une pièce jointe d'un membre passe d'abord par le formateur.
  const aValider = !u.vraiAdmin && (contientLien(`${titre}\n${corps}`) || Boolean(video) || pieces.length > 0);
  const [d] = await q<{ id: string }>(
    `insert into discussions (user_id, titre, corps, categorie_id, video_url, gif_url, statut) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [u.id, titre, corps, categorie, video, gif, aValider ? 'en_attente' : 'publiee']);
  for (const [i, p] of pieces.entries()) {
    await q(`insert into communaute_pieces (discussion_id, nom, type, taille, contenu, position) values ($1, $2, $3, $4, $5, $6)`,
      [d.id, p.nom, p.type, p.contenu.length, p.contenu, i]);
  }
  for (const [i, texte] of sondage.entries()) {
    await q(`insert into sondage_options (discussion_id, texte, position) values ($1, $2, $3)`, [d.id, texte, i]);
  }
  if (!u.vraiAdmin) {
    const admins = await q<{ id: string }>(`select id from users where email = any($1::text[])`, [[...adminEmails()]]);
    if (admins.length) {
      await notifier(admins.map((a) => a.id), aValider
        ? { title: 'Publication à valider dans la Communauté', body: titre, url: `/communaute/${d.id}` }
        : { title: 'Nouvelle publication dans la Communauté', body: titre, url: `/communaute/${d.id}` });
    }
  }
  revalidatePath('/communaute');
  redirect(`/communaute/${d.id}`);
}

// Le formateur valide ou refuse une publication en attente ; son auteur en est prévenu.
export async function moderer(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cible = id(f.get('cible'));
  const valider = f.get('decision') === 'valider';
  if (!cible || !u.admin) return;
  const d = await one<{ user_id: string; titre: string }>(
    `update discussions set statut = $2, activite_at = case when $2 = 'publiee' then now() else activite_at end
     where id = $1 and statut = 'en_attente' returning user_id, titre`, [cible, valider ? 'publiee' : 'refusee']);
  if (d) {
    await notifier([d.user_id], valider
      ? { title: 'Votre publication est en ligne dans la Communauté', body: d.titre, url: `/communaute/${cible}` }
      : { title: 'Votre publication n\u2019a pas été validée', body: d.titre, url: '/communaute' });
  }
  revalidatePath('/communaute');
  revalidatePath(`/communaute/${cible}`);
  if (!valider) redirect('/communaute');
}

// Un vote par membre et par sondage ; revoter change le vote, recliquer sur le même le retire.
export async function voterSondage(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const option = id(f.get('option'));
  if (!option || !(await accesCommunaute(u))) return;
  const o = await one<{ discussion_id: string }>(
    `select o.discussion_id from sondage_options o join discussions d on d.id = o.discussion_id
     where o.id = $1 and d.deleted_at is null and d.hidden_at is null and d.statut = 'publiee'`, [option]);
  if (!o) return;
  const retire = await q(`delete from sondage_votes where user_id = $1 and option_id = $2 returning option_id`, [u.id, option]);
  if (!retire.length) {
    await q(`insert into sondage_votes (user_id, discussion_id, option_id) values ($1, $2, $3)
             on conflict (user_id, discussion_id) do update set option_id = excluded.option_id`, [u.id, o.discussion_id, option]);
  }
  revalidatePath(`/communaute/${o.discussion_id}`);
}

export async function repondre(etat: EtatCommunaute, f: FormData): Promise<EtatCommunaute> {
  const u = await exigerUtilisateur();
  const did = id(f.get('discussion'));
  const corps = propre(f.get('corps'));
  if (!did) return { erreur: 'Cette discussion n\'existe plus.' };
  if (!corps) return { erreur: 'La réponse est vide.' };
  if (corps.length > 3000) return { erreur: 'La réponse dépasse 3 000 caractères.' };
  const refus = await verifier(u, corps);
  if (refus) return { erreur: refus };
  const d = await one<{ user_id: string; titre: string }>(`select user_id, titre from discussions where id = $1 and deleted_at is null and hidden_at is null and (statut = 'publiee' or user_id = $2 or $3::boolean)`, [did, u.id, u.admin]);
  if (!d) return { erreur: 'Cette discussion n\'existe plus.' };
  await q(`insert into discussion_reponses (discussion_id, user_id, corps) values ($1, $2, $3)`, [did, u.id, corps]);
  await q(`update discussions set activite_at = now() where id = $1`, [did]);
  // Préviennent : l'auteur de la question et ceux qui y ont déjà répondu, sauf celui qui écrit.
  const cibles = await q<{ user_id: string }>(
    `select $2::uuid as user_id union select distinct user_id from discussion_reponses where discussion_id = $1 and deleted_at is null`, [did, d.user_id]);
  const ids = cibles.map((c) => c.user_id).filter((x) => x !== u.id);
  if (ids.length) {
    await notifier(ids, { title: u.vraiAdmin ? 'Le formateur a répondu dans la Communauté' : 'Nouvelle réponse dans la Communauté',
      body: `${d.titre} : « ${corps.slice(0, 120)}${corps.length > 120 ? '…' : ''} »`, url: `/communaute/${did}` });
  }
  revalidatePath(`/communaute/${did}`);
  revalidatePath('/communaute');
  return { ok: true, n: (etat.n ?? 0) + 1 };
}

export async function voter(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cible = id(f.get('cible'));
  if (!cible || !(await accesCommunaute(u))) return;
  // Seulement ce que le membre peut voir : une publication en attente d'un autre, ou masquée, ne se vote pas.
  const existe = await one(
    `select 1 from discussions d where d.id = $1 and d.deleted_at is null and d.hidden_at is null and (d.statut = 'publiee' or d.user_id = $2 or $3::boolean)
     union all
     select 1 from discussion_reponses r join discussions d on d.id = r.discussion_id
     where r.id = $1 and r.deleted_at is null and r.hidden_at is null and d.deleted_at is null and d.hidden_at is null
       and (d.statut = 'publiee' or d.user_id = $2 or $3::boolean)`, [cible, u.id, u.admin]);
  if (!existe) return;
  const retire = await q(`delete from communaute_votes where user_id = $1 and cible = $2 returning cible`, [u.id, cible]);
  if (!retire.length) await q(`insert into communaute_votes (user_id, cible) values ($1, $2) on conflict do nothing`, [u.id, cible]);
  const chemin = String(f.get('retour') ?? '');
  revalidatePath(chemin.startsWith('/communaute') ? chemin : '/communaute');
}

// Supprimer : l'auteur, ou le formateur. Épingler : le formateur.
export async function supprimer(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cible = id(f.get('cible'));
  if (!cible) return;
  // Le formateur supprime tout ; un membre, et le formateur en vue client, seulement ce qui est à lui.
  const admin = u.admin;
  const d = await q(`update discussions set deleted_at = now() where id = $1 and ($2 or user_id = $3) returning id`, [cible, admin, u.id]);
  if (d.length) { revalidatePath('/communaute'); redirect('/communaute'); }
  const r = await q<{ discussion_id: string }>(`update discussion_reponses set deleted_at = now() where id = $1 and ($2 or user_id = $3) returning discussion_id`, [cible, admin, u.id]);
  if (r[0]) revalidatePath(`/communaute/${r[0].discussion_id}`);
}

export async function epingler(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cible = id(f.get('cible'));
  if (!cible || !u.admin) return;
  await q(`update discussions set epinglee = not epinglee where id = $1`, [cible]);
  revalidatePath('/communaute');
  revalidatePath(`/communaute/${cible}`);
}
