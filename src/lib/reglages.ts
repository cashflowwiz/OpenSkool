// Les réglages secrets que l'admin colle lui-même (secrets des webhooks, clés d'API) : il n'a pas à toucher aux
// variables de l'hébergeur. Ils sont chiffrés en base (AES-256-GCM) par REGLAGES_CLE, qui ne vit que dans les
// variables du serveur. Une variable d'environnement du même nom passe toujours avant la base.
import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { q } from './db';

export type NomReglage = 'WHOP_API_KEY' | 'WHOP_WEBHOOK_SECRET' | 'STRIPE_SECRET_KEY' | 'STRIPE_WEBHOOK_SECRET' | 'GIPHY_API_KEY'
  | 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'SYSTEME_IO_API_KEY';

// En local seulement (jamais en production), une clé de développement fixe évite d'avoir à en poser une pour essayer.
const CLE_LOCALE = 'cle-de-developpement-locale-a-ne-jamais-utiliser-en-ligne';

function cleDeChiffrement(): Buffer {
  let brute = process.env.REGLAGES_CLE?.trim();
  if ((!brute || brute.includes('{')) && process.env.NODE_ENV !== 'production') brute = CLE_LOCALE;
  if (!brute || brute.length < 32 || brute.includes('{')) throw new Error('REGLAGES_CLE is missing: settings cannot be encrypted.');
  return createHash('sha256').update(brute, 'utf8').digest();
}

export function chiffrer(valeur: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cleDeChiffrement(), iv);
  const corps = Buffer.concat([c.update(valeur, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), corps.toString('base64url')].join('.');
}

export function dechiffrer(paquet: string): string | null {
  const [v, iv, tag, corps] = paquet.split('.');
  if (v !== 'v1' || !iv || !tag || !corps) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', cleDeChiffrement(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(corps, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export async function lireReglage(nom: NomReglage): Promise<string | null> {
  const env = process.env[nom]?.trim();
  if (env) return env;
  const [r] = await q<{ valeur_chiffree: string }>(`select valeur_chiffree from reglages where cle = $1`, [nom]);
  return r ? dechiffrer(r.valeur_chiffree) : null;
}

export async function ecrireReglage(nom: NomReglage, valeur: string | null): Promise<void> {
  if (!valeur) { await q(`delete from reglages where cle = $1`, [nom]); return; }
  await q(`insert into reglages (cle, valeur_chiffree) values ($1, $2)
           on conflict (cle) do update set valeur_chiffree = excluded.valeur_chiffree, modifie_le = now()`, [nom, chiffrer(valeur)]);
}

// Ce que l'admin voit : posé ou non, jamais la valeur.
export async function reglagePose(nom: NomReglage): Promise<boolean> {
  return Boolean(await lireReglage(nom).catch(() => null));
}
