// L'envoi des e-mails. Par défaut chez ExtraOrbital : avec un domaine rattaché au projet, SES_API_URL, SES_API_KEY et
// SES_FROM_DOMAIN sont posées par ExtraOrbital et tout part par leur envoi, depuis e.<domaine>. Ailleurs, deux flux :
// - transactionnel (connexion, bienvenue, réponse à un commentaire) : Resend, repli sur SES ;
// - annonce (nouvelle leçon, mise à jour) : Amazon SES, repli sur Resend.
// Sans aucune clé hors production, l'e-mail est écrit dans .outbox/ pour les essais.
// Un site de démonstration n'envoie rien, quel que soit le service réglé.
import 'server-only';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AwsClient } from 'aws4fetch';
import { EN_PROD, siteDemo } from './config';
import { marque } from './marque';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  flux: 'transactionnel' | 'annonce';
  headers?: Record<string, string>;
  /** Facultatif : le nom ou l'adresse d'expédition de ce message, à la place de ceux du site. */
  from?: { nom?: string; email?: string };
  /** Facultatif : les réponses arrivent à cette adresse. */
  replyTo?: string;
}

// L'expéditeur : MAIL_FROM s'il est posé, sinon le nom de la marque et connexion@<domaine d'envoi d'ExtraOrbital>.
async function expediteurDuSite(): Promise<string> {
  const f = process.env.MAIL_FROM?.trim();
  if (f && !f.includes('{')) return f;
  const domaine = process.env.SES_FROM_DOMAIN?.trim();
  if (domaine) {
    const nom = (await marque()).nom.replace(/["<>\r\n]/g, '').trim() || 'Members area';
    return `"${nom}" <connexion@${domaine}>`;
  }
  throw new Error('MAIL_FROM is missing.');
}

async function expediteur(m: Mail): Promise<string> {
  const nom = m.from?.nom?.replace(/["<>\\\r\n]/g, '').trim(), email = m.from?.email?.trim();
  if (!nom && !email) return expediteurDuSite();
  const base = email && nom ? '' : await expediteurDuSite().catch((e) => { if (email) return ''; throw e; });
  const [, nomSite, emailSite] = /^\s*"?([^"<]*?)"?\s*<([^<>]+)>\s*$/.exec(base) ?? [null, '', base];
  const n = nom || nomSite, a = email || emailSite;
  return n ? `"${n}" <${a}>` : a;
}

// Une réponse d'erreur du service d'envoi : le message n'est pas parti, et son code dit s'il vaut la peine de réessayer.
async function refus(service: string, r: Response): Promise<Error> {
  return Object.assign(new Error(`${service} ${r.status}: ${(await r.text()).slice(0, 200)}`), { http: r.status });
}

// L'identifiant que le service donne au message, quand il en donne un.
async function identifiant(r: Response, ...cles: string[]): Promise<string | null> {
  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  for (const k of cles) if (typeof j?.[k] === 'string') return j[k];
  return null;
}

async function viaResend(m: Mail): Promise<string | null> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: await expediteur(m), to: [m.to], subject: m.subject, html: m.html, text: m.text, headers: m.headers, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw await refus('Resend', r);
  return identifiant(r, 'id');
}

async function viaSes(m: Mail): Promise<string | null> {
  const region = process.env.SES_REGION || 'eu-west-3';
  const aws = new AwsClient({
    accessKeyId: process.env.SES_ACCESS_KEY_ID!,
    secretAccessKey: process.env.SES_SECRET_ACCESS_KEY!,
    region,
    service: 'ses',
  });
  const r = await aws.fetch(`https://email.${region}.amazonaws.com/v2/email/outbound-emails`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      FromEmailAddress: await expediteur(m),
      ...(m.replyTo ? { ReplyToAddresses: [m.replyTo] } : {}),
      Destination: { ToAddresses: [m.to] },
      Content: {
        Simple: {
          Subject: { Data: m.subject, Charset: 'UTF-8' },
          Body: { Html: { Data: m.html, Charset: 'UTF-8' }, Text: { Data: m.text, Charset: 'UTF-8' } },
          Headers: Object.entries(m.headers ?? {}).map(([Name, Value]) => ({ Name, Value })),
        },
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw await refus('SES', r);
  return identifiant(r, 'MessageId');
}

async function viaExtraOrbital(m: Mail): Promise<string | null> {
  const r = await fetch(`${process.env.SES_API_URL}/api/v1/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SES_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: await expediteur(m), to: m.to, subject: m.subject, html: m.html, text: m.text,
      headers: m.replyTo ? { ...m.headers, 'Reply-To': m.replyTo } : m.headers,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw await refus('ExtraOrbital send', r);
  return identifiant(r, 'id', 'messageId', 'MessageId');
}

function versBoite(m: Mail): void {
  const dossier = join(process.cwd(), '.outbox');
  mkdirSync(dossier, { recursive: true });
  const nom = `${Date.now()}-${m.to.replace(/[^a-z0-9@.]/gi, '_')}.json`;
  writeFileSync(join(dossier, nom), JSON.stringify(m, null, 2));
  console.log(`[local email] ${m.to}: ${m.subject} (.outbox/${nom})`);
}

// Les services réglés sur ce site.
const parExtraOrbital = () => Boolean(process.env.SES_API_URL && process.env.SES_API_KEY && process.env.SES_FROM_DOMAIN);
const parResend = () => Boolean(process.env.RESEND_API_KEY);
const parSes = () => Boolean(process.env.SES_ACCESS_KEY_ID && process.env.SES_SECRET_ACCESS_KEY);

/** Faux pour un site en ligne sans service d'envoi : aucun e-mail n'en part, pas même un code de connexion. Une
 *  démonstration et un site en local comptent comme possibles : le message s'y écrit ailleurs (journal, .outbox/). */
export const envoiPossible = (): boolean => !EN_PROD || siteDemo() || Boolean(process.env.MAIL_OUTBOX) || parExtraOrbital() || parResend() || parSes();

// Rend l'identifiant du message chez le service d'envoi (null s'il n'en donne pas).
export async function envoyer(m: Mail): Promise<string | null> {
  // Avant tout service : rattacher un domaine en règle un tout seul, et un visiteur tape souvent l'adresse d'un autre.
  if (siteDemo()) { console.log(`[demo] email not sent: ${m.subject}`); return null; }
  if (parExtraOrbital()) return viaExtraOrbital(m);
  const resend = parResend(), ses = parSes();
  if (m.flux === 'transactionnel') {
    if (resend) return viaResend(m);
    if (ses) return viaSes(m);
  } else {
    if (ses) return viaSes(m);
    if (resend) return viaResend(m);
  }
  // MAIL_OUTBOX : essais de la version de production en local seulement.
  if (EN_PROD && !process.env.MAIL_OUTBOX) throw new Error('No email sending configured: RESEND_API_KEY or the SES keys are missing.');
  versBoite(m);
  return null;
}
