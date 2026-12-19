// La connexion sans mot de passe : un e-mail porte un lien et un code à 6 chiffres.
// - Le lien ouvre une page avec un bouton « Me connecter » : les robots qui pré-ouvrent les liens
//   des e-mails (antivirus, messageries d'entreprise) ne consomment donc pas le jeton.
// - Le code sert quand l'e-mail est lu sur un autre appareil (téléphone) que celui où l'on se connecte.
// - Jeton et code ne sont stockés que par leur empreinte, servent une fois, expirent en 15 minutes
//   (72 heures pour le lien de bienvenue envoyé après un achat). Le code tolère 5 essais.
// - La réponse à une demande est la même que l'adresse soit connue ou non : rien ne révèle qui est client.
// - La session est un jeton aléatoire dans un cookie httpOnly, stocké par empreinte : elle se révoque
//   en base (bouton « Déconnecter tous mes appareils »).
import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { after } from 'next/server';
import { q, one } from './db';
import { cheminSur, egaux, empreinte, jeton, limiter, normaliserEmail, ipDe } from './securite';
import { EN_PROD, estAdmin, definirAdminsBase } from './config';
import { envoyerConnexion } from './mails';
import { creerJetonConnexion, creerUtilisateur } from './comptes';
import { noterVisite } from './visites';
export { creerJetonConnexion, creerUtilisateur, VALIDITE_BIENVENUE_MS } from './comptes';

export const COOKIE = EN_PROD ? '__Host-session' : 'em_session';
const JOUR_MS = 86400e3;
const DUREE_MEMBRE_MS = 30 * JOUR_MS;
const DUREE_ADMIN_MS = 7 * JOUR_MS;
const ESSAIS_CODE = 5;

export interface Utilisateur {
  id: string;
  email: string;
  name: string | null;
  email_notifications: boolean;
  /** Prénom saisi dans le profil : obligatoire pour écrire dans la Communauté et les commentaires. */
  prenom: string | null;
  /** Date de la photo de profil (null sans photo) : sert de version à son adresse. */
  photo_maj: Date | null;
  /** Droits d'administration en vigueur sur la page : faux en vue client. */
  admin: boolean;
  /** Administrateur (le formateur, ou une adresse de ADMIN_EMAILS), vue client ou non : lui seul voit le bouton « Vue client ». */
  vraiAdmin: boolean;
  /** L'administrateur regarde l'espace comme un membre abonné (cookie « vue_client », src/app/actions.ts). */
  vueClient: boolean;
}

export const COOKIE_VUE_CLIENT = 'vue_client';

// Les formateurs enregistrés en base (users.is_admin), pour estAdmin().
export async function rafraichirAdmins(): Promise<void> {
  definirAdminsBase((await q<{ email: string }>(`select email from users where is_admin`)).map((r) => r.email));
}

// --- Les jetons de connexion -------------------------------------------------------------------

export type ResultatDemande = 'envoye' | 'trop';

export async function demanderConnexion(emailBrut: unknown, suite: string): Promise<{ resultat: ResultatDemande; email: string | null }> {
  const email = normaliserEmail(emailBrut);
  const ip = ipDe(await headers());
  if (!(await limiter(`demande-ip:${ip}`, 20, 900))) return { resultat: 'trop', email };
  if (!email) return { resultat: 'envoye', email: null };
  if (!(await limiter(`demande-email:${email}`, 5, 900))) return { resultat: 'trop', email };
  await rafraichirAdmins();
  let user = await one<{ id: string }>(`select id from users where email = $1`, [email]);
  // Les administrateurs peuvent se connecter avant toute vente.
  if (!user && estAdmin(email)) user = await creerUtilisateur(email, null);
  if (user) {
    const { lien, code } = await creerJetonConnexion(user.id);
    // Envoyé après la réponse : le temps de réponse ne trahit pas qu'une adresse est cliente.
    after(() => envoyerConnexion(email, lien, code, suite).catch((e) => console.error('[connexion] email not sent:', (e as Error).message)));
  }
  return { resultat: 'envoye', email };
}

// Consomme un lien : renvoie l'utilisateur si le jeton est valable (et le grille).
export async function consommerLien(lienBrut: unknown): Promise<string | null> {
  if (typeof lienBrut !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(lienBrut)) return null;
  const r = await one<{ user_id: string }>(
    `update login_tokens set used_at = now()
     where token_hash = $1 and used_at is null and expires_at > now()
     returning user_id`,
    [empreinte(lienBrut)],
  );
  return r?.user_id ?? null;
}

// L'état d'un lien sans le consommer, pour la page intermédiaire.
export async function lireLien(lienBrut: unknown): Promise<{ email: string } | null> {
  if (typeof lienBrut !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(lienBrut)) return null;
  return one<{ email: string }>(
    `select u.email from login_tokens t join users u on u.id = t.user_id
     where t.token_hash = $1 and t.used_at is null and t.expires_at > now()`,
    [empreinte(lienBrut)],
  );
}

export type ResultatCode = { ok: true; userId: string } | { ok: false; raison: 'invalide' | 'trop' };

export async function verifierCode(emailBrut: unknown, codeBrut: unknown): Promise<ResultatCode> {
  const email = normaliserEmail(emailBrut);
  const code = typeof codeBrut === 'string' ? codeBrut.replace(/\D/g, '') : '';
  const ip = ipDe(await headers());
  if (!(await limiter(`code-ip:${ip}`, 30, 900))) return { ok: false, raison: 'trop' };
  if (!email || code.length !== 6) return { ok: false, raison: 'invalide' };
  const t = await one<{ id: string; user_id: string; code_hash: string; attempts: number }>(
    `select t.id, t.user_id, t.code_hash, t.attempts from login_tokens t join users u on u.id = t.user_id
     where u.email = $1 and t.used_at is null and t.expires_at > now()
     order by t.created_at desc limit 1`,
    [email],
  );
  // Sans jeton vivant, la même réponse qu'un mauvais code : rien ne dit si l'adresse est cliente.
  if (!t) return { ok: false, raison: 'invalide' };
  // Au plus 10 codes faux par adresse et par jour, tous jetons confondus : au-delà, tout est grillé.
  if (!(await limiter(`code-email:${email}`, 10, 86400))) {
    await q(`update login_tokens set used_at = now() where user_id = $1 and used_at is null`, [t.user_id]);
    return { ok: false, raison: 'trop' };
  }
  // L'essai est compté avant la comparaison, en une seule requête : des envois simultanés ne
  // peuvent pas dépasser les 5 essais d'un code.
  const essai = await one<{ attempts: number }>(
    `update login_tokens set attempts = attempts + 1 where id = $1 and used_at is null and attempts < $2 returning attempts`,
    [t.id, ESSAIS_CODE]);
  if (!essai) return { ok: false, raison: 'trop' };
  if (!egaux(empreinte(`${t.user_id}:${code}`), t.code_hash)) {
    return { ok: false, raison: Number(essai.attempts) >= ESSAIS_CODE ? 'trop' : 'invalide' };
  }
  const pris = await one(`update login_tokens set used_at = now() where id = $1 and used_at is null returning id`, [t.id]);
  return pris ? { ok: true, userId: t.user_id } : { ok: false, raison: 'invalide' };
}

// --- La session --------------------------------------------------------------------------------

export async function ouvrirSession(userId: string): Promise<void> {
  const u = await one<{ email: string }>(`select email from users where id = $1`, [userId]);
  if (!u) return;
  await rafraichirAdmins();
  const duree = estAdmin(u.email) ? DUREE_ADMIN_MS : DUREE_MEMBRE_MS;
  const t = jeton();
  const ua = (await headers()).get('user-agent')?.slice(0, 200) ?? null;
  await q(`insert into sessions (user_id, token_hash, expires_at, user_agent) values ($1, $2, $3, $4)`,
    [userId, empreinte(t), new Date(Date.now() + duree).toISOString(), ua]);
  (await cookies()).set(COOKIE, t, { httpOnly: true, secure: EN_PROD, sameSite: 'lax', path: '/', maxAge: duree / 1000 });
}

export const utilisateurCourant = cache(async (): Promise<Utilisateur | null> => {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t || t.length > 100) return null;
  // Les accès offerts pour un temps (invitations) dont la date est passée se ferment ici, au plus une fois par minute.
  // Ferme les accès dont la date de fin est passée (abonnés partis au bout de leur période, accès offerts échus).
  await (await import('./acces-echus')).fermerAccesEchus().catch((e) => console.error('[acces-echus]', (e as Error).message));
  const s = await one<{ sid: string; last_used_at: Date; id: string; email: string; name: string | null; email_notifications: boolean; prenom: string | null; photo_maj: Date | null; admins: string[] | null }>(
    `select s.id as sid, s.last_used_at, u.id, u.email, u.name, u.email_notifications, u.prenom, u.photo_maj,
       (select array_agg(a.email) from users a where a.is_admin) as admins
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [empreinte(t)],
  );
  if (!s) return null;
  definirAdminsBase(Array.isArray(s.admins) ? s.admins : []);
  // Les sessions et les adresses IP du membre, notées après la réponse (src/lib/visites.ts).
  const ip = ipDe(await headers());
  after(() => noterVisite(s.id, ip).catch(() => {}));
  // Une écriture par heure au plus, pour l'activité : pas à chaque page.
  if (Date.now() - new Date(s.last_used_at).getTime() > 3600e3) {
    await q(`update sessions set last_used_at = now() where id = $1`, [s.sid]);
    await q(`update users set last_seen_at = now() where id = $1`, [s.id]);
  }
  const vraiAdmin = estAdmin(s.email);
  const vueClient = vraiAdmin && (await cookies()).get(COOKIE_VUE_CLIENT)?.value === '1';
  return { id: s.id, email: s.email, name: s.name, email_notifications: s.email_notifications, prenom: s.prenom, photo_maj: s.photo_maj, admin: vraiAdmin && !vueClient, vraiAdmin, vueClient };
});

export async function exigerUtilisateur(suite = '/accueil'): Promise<Utilisateur> {
  const u = await utilisateurCourant();
  if (!u) redirect(`/connexion?suite=${encodeURIComponent(suite)}`);
  return u;
}

// Une page d'administration n'existe pas pour qui n'est pas administrateur.
export async function exigerAdmin(): Promise<Utilisateur> {
  const u = await utilisateurCourant();
  // Après la connexion, retour à la page demandée (src/proxy.ts pose x-chemin).
  if (!u) redirect(`/connexion?suite=${encodeURIComponent(cheminSur((await headers()).get('x-chemin'), '/studio'))}`);
  if (!u.vraiAdmin) notFound();
  // Les pages et actions d'administration gardent leurs droits, même quand la vue client est allumée.
  return { ...u, admin: true, vueClient: false };
}

export async function fermerSession(): Promise<void> {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await q(`delete from sessions where token_hash = $1`, [empreinte(t)]);
  jar.delete(COOKIE);
}

export async function fermerToutesLesSessions(userId: string): Promise<void> {
  await q(`delete from sessions where user_id = $1`, [userId]);
  (await cookies()).delete(COOKIE);
}
