// Twilio, sans leur bibliothèque : envoyer un SMS, vérifier la connexion, vérifier la signature de leurs appels.
import 'server-only';
import { createHmac } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { siteDemo, siteUrl } from '../../config';
import { lireReglage } from '../../reglages';
import { egaux } from '../../securite';
import { boiteLocale, clesTwilio, expediteurRegle, lireExpediteurSms, type Cles } from './reglages';

const API = 'https://api.twilio.com/2010-04-01/Accounts';
const basic = (c: Cles) => `Basic ${Buffer.from(`${c.sid}:${c.token}`).toString('base64')}`;

export const adresseEntrante = () => `${siteUrl()}/api/studio/twilio/entrant`;
export const adresseStatut = () => `${siteUrl()}/api/studio/twilio/statut`;

// Les refus de Twilio les plus courants, en clair.
const CODES: Record<string, string> = {
  20003: 'Twilio refused the keys.', 21211: 'This phone number is not valid.', 21212: 'The sender is not valid.', 21408: 'Your Twilio account is not allowed to text this country.',
  21606: 'This sender cannot send SMS.', 21608: 'A trial Twilio account only texts verified numbers.', 21610: 'This person texted STOP.', 21612: 'This sender cannot reach this number.', 21614: 'This number cannot receive SMS.',
  30003: 'The phone is off or out of reach.', 30004: 'The message was blocked.', 30005: 'This number does not exist.', 30006: 'This is a landline, or the carrier is out of reach.',
  30007: 'The carrier filtered the message.', 30032: 'The toll-free number is not verified.', 30034: 'The US number is not registered (A2P 10DLC).',
};
export const direErreur = (code: unknown, defaut = 'The message was not delivered.'): string => {
  const c = String(code ?? '');
  return CODES[c] ? `${CODES[c]} (${c})` : /^\d+$/.test(c) ? `${defaut} (${c})` : defaut;
};

export interface Parti { ref: string | null; segments: number | null }

export async function envoyerSms(to: string, body: string, messageId: string | null): Promise<Parti> {
  // Avant toute clé, comme pour les e-mails (src/lib/mail.ts) : un site de démonstration n'écrit à personne.
  if (siteDemo()) { console.log('[demo] text not sent'); return { ref: null, segments: null }; }
  const cles = await clesTwilio(), e = await lireExpediteurSms(), de = expediteurRegle(e);
  if (!cles) {
    if (!boiteLocale()) throw new Error('Connect your Twilio account in SMS settings.');
    const dossier = join(process.cwd(), '.outbox');
    mkdirSync(dossier, { recursive: true });
    writeFileSync(join(dossier, `${Date.now()}-sms-${to.replace(/\D/g, '')}.json`), JSON.stringify({ channel: 'sms', to, from: de || null, body, message_id: messageId }, null, 2));
    return { ref: null, segments: null };
  }
  if (!de) throw new Error('Choose your sender in SMS settings.');
  const f = new URLSearchParams({ To: to, Body: body, [e.mode === 'service' ? 'MessagingServiceSid' : 'From']: de });
  // Twilio n'accepte qu'une adresse publique : en local, pas de suivi de livraison.
  if (messageId && siteUrl().startsWith('https://')) f.set('StatusCallback', `${adresseStatut()}?m=${messageId}`);
  const r = await fetch(`${API}/${cles.sid}/Messages.json`, { method: 'POST', headers: { Authorization: basic(cles), 'Content-Type': 'application/x-www-form-urlencoded' }, body: f, signal: AbortSignal.timeout(15000) });
  const j = (await r.json().catch(() => ({}))) as { sid?: string; num_segments?: string; code?: number; message?: string };
  if (!r.ok) throw Object.assign(new Error(direErreur(j.code, `Twilio ${r.status}: ${(j.message ?? 'refused').slice(0, 200)}`)), { http: r.status, code: j.code });
  return { ref: j.sid ?? null, segments: Number(j.num_segments) || null };
}

// La vérification demandée par le créateur : les clés marchent, et l'expéditeur choisi existe sur ce compte.
export async function verifierConnexion(): Promise<{ ok: string } | { erreur: string }> {
  const cles = await clesTwilio();
  if (!cles) return { erreur: 'Paste your Account SID and Auth Token first.' };
  const lire = async (url: string) => {
    const r = await fetch(url, { headers: { Authorization: basic(cles) }, signal: AbortSignal.timeout(10000) });
    return { statut: r.status, corps: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };
  try {
    const c = await lire(`${API}/${cles.sid}.json`);
    if (c.statut === 401 || c.statut === 403 || c.statut === 404) return { erreur: 'Twilio refused these keys. Copy them again from your Twilio console.' };
    if (c.statut !== 200) return { erreur: `Twilio answered ${c.statut}. Try again in a moment.` };
    if (c.corps.status !== 'active') return { erreur: `This Twilio account is ${String(c.corps.status)}.` };
    const compte = `Connected to ${String(c.corps.friendly_name ?? 'your Twilio account')}.`;
    const e = await lireExpediteurSms();
    if (e.mode === 'numero' && e.numero) {
      const n = await lire(`${API}/${cles.sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(e.numero)}`);
      if (n.statut === 200 && !(n.corps.incoming_phone_numbers as unknown[] | undefined)?.length) return { erreur: `${compte} The number ${e.numero} is not on this account.` };
    }
    if (e.mode === 'service' && e.service) {
      const s = await lire(`https://messaging.twilio.com/v1/Services/${e.service}`);
      if (s.statut === 404) return { erreur: `${compte} This Messaging Service is not on this account.` };
    }
    return { ok: compte };
  } catch {
    return { erreur: 'Twilio could not be reached. Try again in a moment.' };
  }
}

// ── La signature des appels de Twilio ───────────────────────────────────────────────────────────────────────
// X-Twilio-Signature = Base64(HMAC-SHA1(Auth Token, adresse appelée + chaque paramètre trié par nom, nom puis valeur)).
export function signature(token: string, url: string, params: Iterable<[string, string]>): string {
  const tri = [...params].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return createHmac('sha1', token).update(url + tri.map(([k, v]) => k + v).join(''), 'utf8').digest('base64');
}

// Lit un appel de Twilio et le vérifie contre l'adresse publique du site (SITE_URL), celle que Twilio a appelée : derrière
// un proxy, l'adresse que voit le serveur n'est pas la bonne. Null si la signature manque ou est fausse.
export async function lireAppel(req: Request): Promise<{ params: URLSearchParams; url: URL } | null> {
  const token = await lireReglage('TWILIO_AUTH_TOKEN');
  const recue = req.headers.get('x-twilio-signature');
  const corps = await req.text();
  if (!token || !recue || corps.length > 100_000) return null;
  const ici = new URL(req.url);
  const params = new URLSearchParams(corps);
  if (!egaux(signature(token, `${siteUrl()}${ici.pathname}${ici.search}`, params), recue)) return null;
  return { params, url: ici };
}
