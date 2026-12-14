// Les comptes et les jetons de connexion, sans rien de propre aux pages (utilisable par les scripts).
import 'server-only';
import { q } from './db';
import { code6, empreinte, jeton } from './securite';

export const VALIDITE_LIEN_MS = 15 * 60e3;
export const VALIDITE_BIENVENUE_MS = 72 * 3600e3;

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

export async function creerUtilisateur(email: string, name: string | null): Promise<{ id: string }> {
  const [u] = await q<{ id: string }>(
    `insert into users (email, name, unsubscribe_token) values ($1, $2, $3)
     on conflict (email) do update set name = coalesce(users.name, excluded.name)
     returning id`,
    [email, name, jeton(18)],
  );
  return u;
}

