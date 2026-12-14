// L'envoi des e-mails. Par défaut chez ExtraOrbital : avec un domaine rattaché au projet, SES_API_URL, SES_API_KEY et
// SES_FROM_DOMAIN sont posées par ExtraOrbital et tout part par leur envoi, depuis e.<domaine>. Ailleurs, deux flux :
// - transactionnel (connexion, bienvenue, réponse à un commentaire) : Resend, repli sur SES ;
// - annonce (nouvelle leçon, mise à jour) : Amazon SES, repli sur Resend.
// Sans aucune clé hors production, l'e-mail est écrit dans .outbox/ pour les essais.
import 'server-only';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AwsClient } from 'aws4fetch';
import { EN_PROD } from './config';
import { marque } from './marque';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  flux: 'transactionnel' | 'annonce';
  headers?: Record<string, string>;
}

// L'expéditeur : MAIL_FROM s'il est posé, sinon le nom de la marque et connexion@<domaine d'envoi d'ExtraOrbital>.
async function expediteur(): Promise<string> {
  const f = process.env.MAIL_FROM?.trim();
  if (f && !f.includes('{')) return f;
  const domaine = process.env.SES_FROM_DOMAIN?.trim();
  if (domaine) {
    const nom = (await marque()).nom.replace(/["<>\r\n]/g, '').trim() || 'Espace membre';
    return `"${nom}" <connexion@${domaine}>`;
  }
  throw new Error('MAIL_FROM manque.');
}

async function viaResend(m: Mail): Promise<void> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: await expediteur(), to: [m.to], subject: m.subject, html: m.html, text: m.text, headers: m.headers }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status} : ${(await r.text()).slice(0, 200)}`);
}

async function viaSes(m: Mail): Promise<void> {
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
      FromEmailAddress: await expediteur(),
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
  if (!r.ok) throw new Error(`SES ${r.status} : ${(await r.text()).slice(0, 200)}`);
}

async function viaExtraOrbital(m: Mail): Promise<void> {
  const r = await fetch(`${process.env.SES_API_URL}/api/v1/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SES_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: await expediteur(), to: m.to, subject: m.subject, html: m.html, text: m.text, headers: m.headers }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Envoi ExtraOrbital ${r.status} : ${(await r.text()).slice(0, 200)}`);
}

function versBoite(m: Mail): void {
  const dossier = join(process.cwd(), '.outbox');
  mkdirSync(dossier, { recursive: true });
  const nom = `${Date.now()}-${m.to.replace(/[^a-z0-9@.]/gi, '_')}.json`;
  writeFileSync(join(dossier, nom), JSON.stringify(m, null, 2));
  console.log(`[e-mail local] ${m.to} : ${m.subject} (.outbox/${nom})`);
}

export async function envoyer(m: Mail): Promise<void> {
  if (process.env.SES_API_URL && process.env.SES_API_KEY && process.env.SES_FROM_DOMAIN) return viaExtraOrbital(m);
  const resend = Boolean(process.env.RESEND_API_KEY);
  const ses = Boolean(process.env.SES_ACCESS_KEY_ID && process.env.SES_SECRET_ACCESS_KEY);
  if (m.flux === 'transactionnel') {
    if (resend) return viaResend(m);
    if (ses) return viaSes(m);
  } else {
    if (ses) return viaSes(m);
    if (resend) return viaResend(m);
  }
  // MAIL_OUTBOX : essais de la version de production en local seulement.
  if (EN_PROD && !process.env.MAIL_OUTBOX) throw new Error('Aucun envoi d\'e-mail branché : RESEND_API_KEY ou les clés SES manquent.');
  versBoite(m);
}
