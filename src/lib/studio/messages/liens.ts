// Les adresses posées dans les e-mails : le pixel d'ouverture et les liens suivis, signés. La clé de signature est
// dérivée de REGLAGES_CLE. Un lien suivi ne mène que vers l'adresse qui a été signée pour ce message : une adresse
// changée à la main est refusée, /e/c n'est donc jamais une redirection ouverte.
import 'server-only';
import { createHmac } from 'node:crypto';
import { siteUrl } from '../../config';
import { egaux } from '../../securite';

const CLE_LOCALE = 'cle-de-developpement-locale-a-ne-jamais-utiliser-en-ligne';

function cle(): Buffer | null {
  let brute = process.env.REGLAGES_CLE?.trim();
  if ((!brute || brute.includes('{')) && process.env.NODE_ENV !== 'production') brute = CLE_LOCALE;
  if (!brute || brute.length < 32 || brute.includes('{')) return null;
  return createHmac('sha256', brute).update('openfunnel/emails/liens/v1').digest();
}

function signer(...parts: string[]): string | null {
  const k = cle();
  return k ? createHmac('sha256', k).update(JSON.stringify(parts)).digest('base64url').slice(0, 24) : null;
}
const verifier = (s: string, ...parts: string[]): boolean => { const bon = signer(...parts); return Boolean(bon) && typeof s === 'string' && egaux(s, bon!); };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const estUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

// Sans clé de signature, les liens partent tels quels : l'e-mail marche, sans suivi.
export function lienSuivi(messageId: string, url: string): string {
  const s = signer('c', messageId, url);
  return s ? `${siteUrl()}/e/c/${messageId}/${s}?u=${encodeURIComponent(url)}` : url;
}
export const verifierLien = (messageId: string, signature: string, url: string): boolean =>
  estUuid(messageId) && /^https?:\/\//i.test(url) && verifier(signature, 'c', messageId, url);

export function pixel(messageId: string): string | null {
  const s = signer('o', messageId);
  return s ? `${siteUrl()}/e/o/${messageId}/${s}` : null;
}
export const verifierPixel = (messageId: string, signature: string): boolean => estUuid(messageId) && verifier(signature, 'o', messageId);

const suite = (messageId?: string | null) => (messageId ? `?m=${messageId}` : '');
export const lienPreferences = (jeton: string, messageId?: string | null) => `${siteUrl()}/e/preferences/${jeton}${suite(messageId)}`;
export const lienUnClic = (jeton: string, messageId?: string | null) => `${siteUrl()}/e/u/${jeton}${suite(messageId)}`;
export const lienConfirmer = (jeton: string) => `${siteUrl()}/e/confirmer/${jeton}`;
