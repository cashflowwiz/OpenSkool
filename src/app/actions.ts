'use server';
// Les actions des membres. Chacune revérifie la session et le droit sur la leçon : aucune ne fait
// confiance à ce que la page a affiché.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, one } from '@/lib/db';
import { exigerUtilisateur, fermerToutesLesSessions, type Utilisateur } from '@/lib/auth';
import { produitsAccessibles } from '@/lib/contenu';
import { limiter, contientLien } from '@/lib/securite';
import { notifier } from '@/lib/notifications';
import { emettre } from '@/lib/studio/evenements';
import { accueilAdmin } from '@/lib/outils';
import { lireLiens, lireLieux, lirePhoto } from '@/lib/profil';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: FormDataEntryValue | null) => (typeof v === 'string' && UUID.test(v) ? v : null);

async function leconAutorisee(u: Utilisateur, lessonId: string | null) {
  if (!lessonId) return null;
  const l = await one<{ id: string; product_id: string; is_free_preview: boolean; published: boolean; slug: string; pslug: string; title: string }>(
    `select l.id, l.product_id, l.is_free_preview, l.published, l.slug, p.slug as pslug, l.title
     from lessons l join products p on p.id = l.product_id where l.id = $1`, [lessonId]);
  if (!l || (!l.published && !u.admin)) return null;
  const acces = (await produitsAccessibles(u)).has(l.product_id);
  return { ...l, acces };
}

export async function marquerLecon(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const l = await leconAutorisee(u, id(f.get('lesson')));
  if (!l || (!l.acces && !l.is_free_preview)) return;
  if (f.get('fait') === '1') {
    const neuve = await q(`insert into progress (user_id, lesson_id) values ($1, $2) on conflict do nothing returning lesson_id`, [u.id, l.id]);
    // Le studio le sait aussi (automatisations, fiche), si ce membre y est un contact.
    const contact = neuve.length ? await one<{ id: string }>(`select id from contacts where email = $1 and deleted_at is null`, [u.email]) : null;
    if (contact) await emettre(contact.id, 'lesson.completed', { lesson_id: l.id, course_id: l.product_id });
  } else {
    await q(`delete from progress where user_id = $1 and lesson_id = $2`, [u.id, l.id]);
  }
  revalidatePath(`/p/${l.pslug}`, 'layout');
  const suite = typeof f.get('suite') === 'string' ? String(f.get('suite')) : '';
  if (f.get('fait') === '1' && /^\/p\/[a-z0-9-]+\/[a-z0-9-]+$/.test(suite)) redirect(suite);
}

export async function voterLecon(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const l = await leconAutorisee(u, id(f.get('lesson')));
  if (!l || (!l.acces && !l.is_free_preview)) return;
  const v = f.get('valeur') === '-1' ? -1 : 1;
  const avant = await one<{ value: number }>(`select value from lesson_votes where user_id = $1 and lesson_id = $2`, [u.id, l.id]);
  if (avant && Number(avant.value) === v) await q(`delete from lesson_votes where user_id = $1 and lesson_id = $2`, [u.id, l.id]);
  else await q(`insert into lesson_votes (user_id, lesson_id, value) values ($1,$2,$3) on conflict (user_id, lesson_id) do update set value = excluded.value`, [u.id, l.id, v]);
  revalidatePath(`/p/${l.pslug}/${l.slug}`);
}

export interface EtatCommentaire { ok?: boolean; erreur?: string; n?: number }

export async function commenter(etat: EtatCommentaire, f: FormData): Promise<EtatCommentaire> {
  const u = await exigerUtilisateur();
  const l = await leconAutorisee(u, id(f.get('lesson')));
  if (!l || !l.acces) return { erreur: 'Comments are for members of this course only.' };
  if (!u.prenom) return { erreur: 'Add your first name in My account, Profile tab, to comment.' };
  const texte = String(f.get('body') ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!texte) return { erreur: 'The comment is empty.' };
  if (texte.length > 2000) return { erreur: 'The comment is over 2,000 characters.' };
  // Aucun lien externe dans les commentaires des membres ; le formateur, lui, peut en mettre.
  if (!u.vraiAdmin && contientLien(texte)) return { erreur: 'Links aren\'t allowed in comments.' };
  if (!u.admin && !(await limiter(`commentaire:${u.id}`, 10, 600))) return { erreur: 'You\'re commenting a lot in a short time. Try again in a few minutes.' };

  let parent: { id: string; user_id: string } | null = null;
  const parentId = id(f.get('parent'));
  if (parentId) {
    // Une réponse se rattache toujours au commentaire de tête : un seul niveau de fil.
    parent = await one(`select coalesce(parent_id, id) as id, user_id from comments where id = $1 and lesson_id = $2 and deleted_at is null and hidden_at is null`, [parentId, l.id]);
    if (!parent) return { erreur: 'This comment no longer exists.' };
  }
  await q(`insert into comments (lesson_id, user_id, parent_id, body) values ($1, $2, $3, $4)`, [l.id, u.id, parent?.id ?? null, texte]);
  if (parent) {
    const auteur = await one<{ user_id: string }>(`select user_id from comments where id = $1`, [parent.id]);
    const cibles = [auteur?.user_id, parent.user_id].filter((x): x is string => Boolean(x) && x !== u.id);
    if (cibles.length) {
      await notifier(cibles, {
        title: u.admin ? 'The creator replied to your comment' : 'New reply to your comment',
        body: `${l.title}: “${texte.slice(0, 120)}${texte.length > 120 ? '…' : ''}”`,
        url: `/p/${l.pslug}/${l.slug}?onglet=commentaires`,
      });
    }
  }
  revalidatePath(`/p/${l.pslug}/${l.slug}`);
  return { ok: true, n: (etat.n ?? 0) + 1 };
}

export async function supprimerCommentaire(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cid = id(f.get('comment'));
  if (!cid) return;
  const c = await one<{ lslug: string; pslug: string }>(
    u.admin
      ? `update comments c set deleted_at = now() from lessons l, products p where c.id = $1 and l.id = c.lesson_id and p.id = l.product_id returning l.slug as lslug, p.slug as pslug`
      : `update comments c set deleted_at = now() from lessons l, products p where c.id = $1 and c.user_id = $2 and l.id = c.lesson_id and p.id = l.product_id returning l.slug as lslug, p.slug as pslug`,
    u.admin ? [cid] : [cid, u.id]);
  if (c) revalidatePath(`/p/${c.pslug}/${c.lslug}`);
}

export async function voterCommentaire(f: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  const cid = id(f.get('comment'));
  if (!cid) return;
  const c = await one<{ lesson_id: string }>(`select lesson_id from comments where id = $1 and deleted_at is null and hidden_at is null`, [cid]);
  const l = await leconAutorisee(u, c?.lesson_id ?? null);
  if (!l || !l.acces) return;
  const supprime = await q(`delete from comment_votes where user_id = $1 and comment_id = $2 returning comment_id`, [u.id, cid]);
  if (!supprime.length) await q(`insert into comment_votes (user_id, comment_id) values ($1, $2) on conflict do nothing`, [u.id, cid]);
  revalidatePath(`/p/${l.pslug}/${l.slug}`);
}

export async function toutLire(): Promise<void> {
  const u = await exigerUtilisateur();
  await q(`update notifications set read_at = now() where user_id = $1 and read_at is null`, [u.id]);
  revalidatePath('/', 'layout');
}

export interface EtatProfil { ok?: boolean; erreur?: string }

export async function majProfil(_: EtatProfil, f: FormData): Promise<EtatProfil> {
  const u = await exigerUtilisateur();
  const prenom = String(f.get('prenom') ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const nom = String(f.get('nom') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  if (!prenom) return { erreur: 'First name is required.' };
  const liens = lireLiens(f);
  const lieux = lireLieux(f);
  const photo = lirePhoto(f.get('photo'));
  const retirer = f.get('retirer_photo') === '1';
  // Liens et lieux passent en texte puis deviennent du jsonb dans la base : typé jsonb, le pilote en ligne les ré-encodait
  // en chaîne JSON (une chaîne au lieu d'une liste), et /compte plantait.
  await q(
    `update users set prenom = $2, nom = $3, name = $4, liens = $5::text::jsonb, lieux = $6::text::jsonb, email_notifications = $7,
       photo = case when $8::boolean then null when $9::bytea is not null then $9::bytea else photo end,
       photo_maj = case when $8::boolean then null when $9::bytea is not null then now() else photo_maj end
     where id = $1`,
    [u.id, prenom, nom, [prenom, nom].filter(Boolean).join(' '), JSON.stringify(liens), JSON.stringify(lieux), f.get('emails') === 'on', retirer, photo]);
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function deconnexionPartout(): Promise<void> {
  const u = await exigerUtilisateur();
  await fermerToutesLesSessions(u.id);
  redirect('/connexion');
}

// Le bouton « Vue client » de la barre du haut, réservé à l'administrateur : il regarde l'espace comme un abonné
// (pas de brouillons, pas de lien Admin, formations publiées ouvertes), puis revient à sa vue d'un second clic.
export async function basculerVueClient(form: FormData): Promise<void> {
  const u = await exigerUtilisateur();
  if (!u.vraiAdmin) return;
  const allumer = form.get('allumer') === '1';
  const { cookies } = await import('next/headers');
  const { COOKIE_VUE_CLIENT } = await import('@/lib/auth');
  const { EN_PROD } = await import('@/lib/config');
  const jar = await cookies();
  if (allumer) jar.set(COOKIE_VUE_CLIENT, '1', { httpOnly: true, secure: EN_PROD, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
  else jar.delete(COOKIE_VUE_CLIENT);
  revalidatePath('/', 'layout');
  redirect(allumer ? '/accueil' : await accueilAdmin());
}
