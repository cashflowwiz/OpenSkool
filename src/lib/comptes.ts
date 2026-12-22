// Les comptes et les jetons de connexion, sans rien de propre aux pages (utilisable par les scripts).
import 'server-only';
import { one, q } from './db';
import { code6, egaux, empreinte, jeton, limiter } from './securite';

export const VALIDITE_LIEN_MS = 15 * 60e3;
export const VALIDITE_BIENVENUE_MS = 72 * 3600e3;
const ESSAIS_CODE = 5;

export async function creerJetonConnexion(userId: string, validiteMs = VALIDITE_LIEN_MS): Promise<{ lien: string; code: string }> {
  const lien = jeton();
  const code = code6();
  // Une seule demande vivante par personne : la plus récente.
  await q(`update login_tokens set used_at = now() where user_id = $1 and used_at is null`, [userId]);
  await q(
    `insert into login_tokens (user_id, token_hash, code_hash, expires_at) values ($1, $2, $3, $4)`,
    [userId, empreinte(lien), empreinte(`${userId}:${code}`), new Date(Date.now() + validiteMs).toISOString()],
  );
  return { lien, code };
}

// Essaie un code : l'identifiant de la personne s'il est juste (il ne sert qu'une fois), sinon null, toujours sans dire
// pourquoi. Une adresse inconnue, un mauvais code et un code qui a épuisé ses essais ont la même réponse : une autre dirait
// que l'adresse est cliente.
export async function essayerCode(email: string, code: string): Promise<string | null> {
  const t = await one<{ id: string; user_id: string; code_hash: string }>(
    `select t.id, t.user_id, t.code_hash from login_tokens t join users u on u.id = t.user_id
     where u.email = $1 and t.used_at is null and t.expires_at > now()
     order by t.created_at desc limit 1`,
    [email],
  );
  if (!t) return null;
  // Au plus 10 codes faux par adresse et par jour, tous jetons confondus : au-delà, tout est grillé.
  if (!(await limiter(`code-email:${email}`, 10, 86400))) {
    await q(`update login_tokens set used_at = now() where user_id = $1 and used_at is null`, [t.user_id]);
    return null;
  }
  // L'essai est compté avant la comparaison, en une seule requête : des envois simultanés ne
  // peuvent pas dépasser les 5 essais d'un code.
  const essai = await one(`update login_tokens set attempts = attempts + 1 where id = $1 and used_at is null and attempts < $2 returning id`, [t.id, ESSAIS_CODE]);
  if (!essai || !egaux(empreinte(`${t.user_id}:${code}`), t.code_hash)) return null;
  return (await one(`update login_tokens set used_at = now() where id = $1 and used_at is null returning id`, [t.id])) ? t.user_id : null;
}

export async function creerUtilisateur(email: string, name: string | null): Promise<{ id: string }> {
  const [u] = await q<{ id: string }>(
    `insert into users (email, name, unsubscribe_token) values ($1, $2, $3)
     on conflict (email) do update set name = coalesce(users.name, excluded.name)
     returning id`,
    [email, name, jeton(18)],
  );
  return u;
}

