// E-mails et SMS du studio : envoi unique, accords, liens signés, séquences, heures permises, STOP. Base en mémoire ;
// les e-mails et les SMS s'écrivent dans un dossier .outbox temporaire.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.SITE_URL = 'https://studio.example.com';
process.env.TIMEZONE = 'Europe/Paris';
for (const k of ['RESEND_API_KEY', 'SES_API_URL', 'SES_ACCESS_KEY_ID', 'MAIL_FROM', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']) delete process.env[k];

import { q, one } from '../src/lib/db';
import { ajouterTag, changerStatutEmail, changerStatutSms, contactParId, enregistrerContact, type Contact } from '../src/lib/studio/contacts';
import { emettre } from '../src/lib/studio/evenements';
import { executerTaches } from '../src/lib/studio/taches';
import { ecrireExpediteur } from '../src/lib/studio/expediteur';
import { ecrireDateLocale, enLocal, lireDateLocale, versUtc } from '../src/lib/studio/messages/fuseaux';
import { creneau, etapesPassees, prochaineEtape } from '../src/lib/studio/messages/etapes';
import { remplacer } from '../src/lib/studio/messages/variables';
import { rendreEmail } from '../src/lib/studio/messages/rendu';
import { lienSuivi, verifierLien, verifierPixel } from '../src/lib/studio/messages/liens';
import { envoyerEmailAuContact } from '../src/lib/studio/messages/envoi';
import { arreter, compter, creerBroadcast, deprogrammer, ecrireDestinataires, ecrireTexte, envoyerLot, lireBroadcast, programmer } from '../src/lib/studio/messages/broadcasts';
import { chiffres, desinscrire, noterClic, noterOuverture } from '../src/lib/studio/messages/suivi';
import { aRelancer, avancerSequence, inscrireSequence, relancerTermines, sortirSequence } from '../src/lib/studio/messages/sequences';
import { confirmer } from '../src/lib/studio/messages/confirmation';
import { classer } from '../src/lib/studio/messages/registre';
import { avecMention, lisser, taille } from '../src/lib/studio/sms/segments';
import { lieuDe, PAYS } from '../src/lib/studio/sms/pays';
import { ferieFrancais, HEURES_DEFAUT, ouverturePour } from '../src/lib/studio/sms/heures';
import { lireMot } from '../src/lib/studio/sms/mots';
import { lireAppel, signature } from '../src/lib/studio/sms/twilio';
import { envoyerSmsAuContact } from '../src/lib/studio/sms/envoi';
import { ecrireExpediteurSms, ecrireHeures, lireExpediteurSms } from '../src/lib/studio/sms/reglages';
import { noterStatut, recevoir } from '../src/lib/studio/sms/reception';

const ici = process.cwd();
const boite = mkdtempSync(join(tmpdir(), 'studio-messages-'));
before(() => { symlinkSync(join(ici, 'db'), join(boite, 'db')); process.chdir(boite); });
after(() => { process.chdir(ici); rmSync(boite, { recursive: true, force: true }); });

type Parti = { to: string; subject?: string; html?: string; text?: string; body?: string; channel?: string; headers?: Record<string, string>; flux?: string };
function partis(): Parti[] {
  let f: string[] = [];
  try { f = readdirSync(join(boite, '.outbox')).sort(); } catch { /* rien n'est parti */ }
  return f.map((x) => JSON.parse(readFileSync(join(boite, '.outbox', x), 'utf8')) as Parti);
}
const pour = (to: string) => partis().filter((m) => m.to === to);
// Toujours ouvert : les essais d'envoi ne dépendent pas de l'heure à laquelle ils tournent.
const OUVERT = { generale: { jours: [0, 1, 2, 3, 4, 5, 6], debut: '00:00', fin: '23:59' }, pays: {} };
const FERME = () => { const d = enLocal(new Date(Date.now() - 3 * 3600e3), 'Europe/Paris'); return { generale: { jours: [(d.jour + 3) % 7], debut: '10:00', fin: '11:00' }, pays: {} }; };

beforeEach(async () => {
  rmSync(join(boite, '.outbox'), { recursive: true, force: true });
  await q(`delete from jobs`);
  await ecrireExpediteur({ nom: 'Atelier', email: 'hello@example.com', repondre_a: 'reply@example.com', adresse_postale: '1 Main Street\nSpringfield' });
  await ecrireHeures(OUVERT);
});

let n = 0;
async function contact(plus: Partial<{ phone: string; prenom: string; unconfirmed: boolean; sms: boolean }> = {}): Promise<Contact> {
  const { contact: c } = await enregistrerContact({ email: `c${++n}@example.com`, phone: plus.phone, first_name: plus.prenom, unconfirmed: plus.unconfirmed });
  if (plus.sms) await changerStatutSms(c.id, 'opted_in', { source: 'essai' });
  return (await contactParId(c.id))!;
}
const statut = async (id: string) => (await contactParId(id))!;
const nb = async (sql: string, args: unknown[]) => Number((await one<{ n: number }>(sql, args))!.n);

// ── Les dates ───────────────────────────────────────────────────────────────────────────────────────────────

test('une heure locale devient le bon instant, changements d\'heure compris', () => {
  const p = 'Europe/Paris';
  assert.equal(versUtc({ a: 2026, m: 1, j: 15 }, 9, 0, p).toISOString(), '2026-01-15T08:00:00.000Z');
  assert.equal(versUtc({ a: 2026, m: 7, j: 15 }, 9, 0, p).toISOString(), '2026-07-15T07:00:00.000Z');
  // 29 mars 2026 : 2 h 30 n'existe pas, 3 h 30 à la place.
  assert.equal(versUtc({ a: 2026, m: 3, j: 29 }, 2, 30, p).toISOString(), '2026-03-29T01:30:00.000Z');
  // 25 octobre 2026 : 2 h 30 existe deux fois, la première compte.
  assert.equal(versUtc({ a: 2026, m: 10, j: 25 }, 2, 30, p).toISOString(), '2026-10-25T00:30:00.000Z');
  assert.equal(versUtc({ a: 2026, m: 11, j: 1 }, 1, 30, 'America/New_York').toISOString(), '2026-11-01T05:30:00.000Z');
  assert.equal(lireDateLocale('2026-07-15T09:00', p)!.toISOString(), '2026-07-15T07:00:00.000Z');
  assert.equal(lireDateLocale('2026-02-30T09:00', p), null);
  assert.equal(ecrireDateLocale(new Date('2026-07-15T07:00:00Z'), p), '2026-07-15T09:00');
});

test('les délais d\'une séquence : jours du calendrier, heure et jours d\'envoi', () => {
  const p = 'Europe/Paris', tous = [0, 1, 2, 3, 4, 5, 6], ouvres = [1, 2, 3, 4, 5];
  const le = (base: string, delay_minutes: number, send_time: string | null, days: number[], maintenant?: string) =>
    creneau(new Date(base), { delay_minutes, send_time, days }, p, maintenant ? new Date(maintenant) : undefined).toISOString();
  assert.equal(le('2026-12-16T10:00:00Z', 90, null, tous), '2026-12-16T11:30:00.000Z');
  // « 1 jour, à 9 h » après un envoi parti à 9 h et 5 secondes : le lendemain, pas le surlendemain.
  assert.equal(le('2026-12-16T08:00:05Z', 1440, '09:00', tous), '2026-12-17T08:00:00.000Z');
  // Sans délai, à 9 h : aujourd'hui s'il est 8 h, demain s'il est 10 h.
  assert.equal(le('2026-12-16T07:00:00Z', 0, '09:00', tous), '2026-12-16T08:00:00.000Z');
  assert.equal(le('2026-12-16T09:00:00Z', 0, '09:00', tous), '2026-12-17T08:00:00.000Z');
  // Vendredi + 1 jour, du lundi au vendredi : lundi, à la même heure.
  assert.equal(le('2026-12-18T14:20:00Z', 1440, null, ouvres), '2026-12-21T14:20:00.000Z');
  assert.equal(le('2026-12-18T14:20:00Z', 1440, '09:00', ouvres), '2026-12-21T08:00:00.000Z');
  // Le passage à l'heure d'été : la même heure locale.
  assert.equal(le('2026-03-28T09:00:00Z', 1440, null, tous), '2026-03-29T08:00:00.000Z');
  assert.equal(le('2026-03-28T09:00:00Z', 2880, '10:00', tous), '2026-03-30T08:00:00.000Z');
  // Une date déjà passée va au premier créneau qui vient, jamais dans le passé.
  assert.equal(le('2026-10-01T08:00:00Z', 1440, '09:00', tous, '2026-12-16T12:00:00Z'), '2026-12-17T08:00:00.000Z');
  assert.equal(le('2026-10-01T08:00:00Z', 1440, null, tous, '2026-12-16T12:00:00Z'), '2026-12-16T12:00:00.000Z');
});

test('réordonner, insérer ou couper une étape ne renvoie jamais un message déjà passé', () => {
  const inscrit = new Date('2026-12-01T00:00:00Z');
  const e = (id: string, position: number, active = true, created_at = '2026-11-01T00:00:00Z') => ({ id, position, active, created_at });
  const [A, B, C] = [e('a', 0), e('b', 1), e('c', 2)];
  assert.equal(prochaineEtape([A, B, C], ['a'], inscrit)?.id, 'b');
  // A passée en dernier : B et C restent dues, A ne revient pas.
  const tourne = [e('b', 0), e('c', 1), e('a', 2)];
  assert.equal(prochaineEtape(tourne, ['a'], inscrit)?.id, 'b');
  assert.equal(prochaineEtape(tourne, ['a', 'b', 'c'], inscrit), null);
  // Une étape créée après l'inscription, glissée avant le point atteint, ne revient pas en arrière ; après, elle part.
  const X = e('x', 0, true, '2026-12-10T00:00:00Z');
  assert.equal(prochaineEtape([X, e('a', 1), e('b', 2), e('c', 3)], ['a', 'b'], inscrit)?.id, 'c');
  assert.equal(prochaineEtape([e('a', 0), { ...X, position: 1 }, e('b', 2)], ['a'], inscrit)?.id, 'x');
  // Une étape coupée au passage est passée pour de bon.
  const coupee = [A, e('b', 1, false), C];
  assert.equal(prochaineEtape(coupee, ['a'], inscrit)?.id, 'c');
  assert.deepEqual(etapesPassees(coupee, ['a'], 'c').sort(), ['a', 'b', 'c']);
});

// ── Le rendu ────────────────────────────────────────────────────────────────────────────────────────────────

test('les valeurs des variables restent du texte', () => {
  assert.equal(remplacer('Hi {{first_name|there}}, {{ville}}{{rien}}', { first_name: '', ville: 'Lyon' }), 'Hi there, Lyon');
  assert.equal(remplacer('Hi {{ First_Name | you }}', { first_name: 'Léa\r\nBcc: x@example.com' }), 'Hi Léa Bcc: x@example.com');
  const r = rendreEmail({
    subject: 'Hi {{first_name}}', body_md: 'Hi **{{first_name}}** [go](https://example.com/?e={{email}}) [x]({{site}}) <script>alert(1)</script> [y](javascript:alert(1))',
    valeurs: { first_name: '[clic](https://evil.example) <img src=x>', email: 'a+b@example.com', site: 'javascript:alert(1)' }, marque: 'M', site: 'https://s.example.com',
  });
  assert.ok(!r.html.includes('href="https://evil.example"') && !r.html.includes('<img src=x') && !r.html.includes('<script') && !r.html.includes('javascript:'));
  assert.ok(r.html.includes('https://example.com/?e=a%2Bb%40example.com'));
  assert.ok(r.text.includes('go (https://example.com/?e=a%2Bb%40example.com)'));
  assert.ok(!r.html.includes('Unsubscribe'));
});

// ── L'envoi ─────────────────────────────────────────────────────────────────────────────────────────────────

test('un e-mail de marketing porte l\'adresse postale, la désinscription en un clic, le pixel et des liens signés', async () => {
  const c = await contact({ prenom: 'Léa' });
  const r = await envoyerEmailAuContact(c.id, { subject: 'Hello {{first_name}}', preview: 'P', body_md: '[Read](https://example.com/a)', kind: 'automation', cle: 'k1' });
  assert.equal(r.statut, 'sent');
  const [m] = pour(c.email!);
  assert.equal(m.subject, 'Hello Léa');
  assert.equal(m.flux, 'annonce');
  assert.ok(m.html!.includes('1 Main Street<br>Springfield') && m.text!.includes('1 Main Street'));
  assert.equal(m.headers!['List-Unsubscribe'], `<https://studio.example.com/e/u/${c.token}?m=${r.messageId}>`);
  assert.equal(m.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(m.html!.includes(`/e/o/${r.messageId}/`) && m.html!.includes(`/e/c/${r.messageId}/`));
  assert.ok(m.html!.includes(`/e/preferences/${c.token}?m=${r.messageId}`));
  // Le même envoi rejoué ne part pas deux fois.
  const encore = await envoyerEmailAuContact(c.id, { subject: 'Hello {{first_name}}', body_md: 'x', kind: 'automation', cle: 'k1' });
  assert.deepEqual([encore.statut, encore.messageId], ['sent', r.messageId]);
  assert.equal(pour(c.email!).length, 1);
});

test('un e-mail de service n\'a ni pixel, ni lien suivi, ni désinscription, et part à un désinscrit', async () => {
  const c = await contact();
  await changerStatutEmail(c.id, 'unsubscribed');
  assert.equal((await envoyerEmailAuContact(c.id, { subject: 'News', body_md: 'x', kind: 'automation' })).statut, 'skipped');
  assert.equal((await envoyerEmailAuContact(c.id, { subject: 'Receipt', body_md: '[Open](https://example.com/r)', kind: 'transactional' })).statut, 'sent');
  const [m, ...reste] = pour(c.email!);
  assert.equal(reste.length, 0);
  assert.ok(!/\/e\/(o|c|u|preferences)\//.test(m.html!) && !m.headers && m.flux === 'transactionnel');
  await changerStatutEmail(c.id, 'bounced');
  assert.equal((await envoyerEmailAuContact(c.id, { subject: 'Receipt', body_md: 'x', kind: 'transactional' })).statut, 'skipped');
});

test('sans adresse postale, le marketing ne part pas et pourra partir ensuite', async () => {
  const c = await contact();
  await ecrireExpediteur({ nom: 'A', email: '', repondre_a: '', adresse_postale: ' ' });
  const m = { subject: 'S', body_md: 'x', kind: 'sequence' as const, cle: 'postal-1' };
  assert.equal((await envoyerEmailAuContact(c.id, m)).statut, 'skipped');
  assert.equal((await envoyerEmailAuContact(c.id, { ...m, kind: 'transactional', cle: 'postal-2' })).statut, 'sent');
  await ecrireExpediteur({ nom: 'A', email: '', repondre_a: '', adresse_postale: '1 Main Street' });
  assert.equal((await envoyerEmailAuContact(c.id, m)).statut, 'sent');
});

test('un service en panne se reprend, une réponse perdue ne se renvoie jamais', async () => {
  assert.equal(classer(Object.assign(new Error('x'), { http: 503 })).sorte, 'reprendre');
  assert.equal(classer(Object.assign(new Error('x'), { http: 422 })).sorte, 'refuse');
  assert.equal(classer(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })).sorte, 'reprendre');
  assert.equal(classer(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })).sorte, 'inconnu');
  assert.equal(classer(Object.assign(new Error('t'), { name: 'TimeoutError' })).sorte, 'inconnu');

  const c = await contact(), vrai = globalThis.fetch;
  process.env.RESEND_API_KEY = 'essai';
  let appels = 0, reponse: () => Promise<Response> = async () => new Response('down', { status: 503 });
  globalThis.fetch = (async () => { appels++; return reponse(); }) as typeof fetch;
  try {
    const m = { subject: 'S', body_md: 'x', kind: 'automation' as const, cle: 'panne-1' };
    assert.equal((await envoyerEmailAuContact(c.id, m)).statut, 'failed');
    assert.equal((await envoyerEmailAuContact(c.id, m)).statut, 'failed');
    assert.equal(appels, 1);
    reponse = async () => Response.json({ id: 'msg_1' });
    await q(`update jobs set run_at = now() where kind = 'messages.renvoyer'`);
    await executerTaches();
    const l = await one<{ status: string; provider_ref: string }>(`select status, provider_ref from messages_out where cle = 'panne-1'`);
    assert.deepEqual([l!.status, l!.provider_ref, appels], ['sent', 'msg_1', 2]);

    reponse = async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); };
    assert.equal((await envoyerEmailAuContact(c.id, { ...m, cle: 'panne-2' })).statut, 'failed');
    await executerTaches();
    assert.equal((await envoyerEmailAuContact(c.id, { ...m, cle: 'panne-2' })).statut, 'failed');
    assert.equal(appels, 3);
    assert.equal(await nb(`select count(*)::int as n from jobs where done_at is null and kind = 'messages.renvoyer'`, []), 0);
  } finally { globalThis.fetch = vrai; delete process.env.RESEND_API_KEY; }
});

// ── Le suivi ────────────────────────────────────────────────────────────────────────────────────────────────

test('un lien ou un pixel falsifié est refusé', () => {
  const id = '11111111-2222-4333-8444-555555555555', url = 'https://example.com/page?a=1&b=2';
  const u = new URL(lienSuivi(id, url)), s = u.pathname.split('/')[4];
  assert.equal(u.searchParams.get('u'), url);
  assert.ok(verifierLien(id, s, url));
  assert.ok(!verifierLien(id, s, 'https://evil.example'));
  assert.ok(!verifierLien(id.replace('1', '2'), s, url));
  assert.ok(!verifierLien(id, `${s.slice(0, -1)}${s.endsWith('A') ? 'B' : 'A'}`, url));
  assert.ok(!verifierLien(id, '', url));
  assert.ok(!verifierPixel(id, s));
});

test('une ouverture compte une fois par message, un clic une fois par lien', async () => {
  const c = await contact();
  const { messageId } = await envoyerEmailAuContact(c.id, { subject: 'S', body_md: 'x', kind: 'automation' });
  await noterOuverture(messageId!); await noterOuverture(messageId!);
  await noterClic(messageId!, 'https://example.com/1'); await noterClic(messageId!, 'https://example.com/1'); await noterClic(messageId!, 'https://example.com/2');
  assert.equal(await nb(`select count(*)::int as n from events where contact_id = $1 and type = 'email.opened'`, [c.id]), 1);
  assert.equal(await nb(`select count(*)::int as n from events where contact_id = $1 and type = 'email.clicked'`, [c.id]), 2);
});

// ── Les envois à une liste ──────────────────────────────────────────────────────────────────────────────────

test('une newsletter part une fois à chaque contact actif de la liste, et reprend où elle s\'est arrêtée', async () => {
  const dedans = [], tag = { name: 'Liste A' };
  for (let k = 0; k < 7; k++) { const c = await contact(); await ajouterTag(c.id, tag); dedans.push(c); }
  const exclu = await contact(); await ajouterTag(exclu.id, tag); await ajouterTag(exclu.id, { name: 'Client A' });
  const parti = await contact(); await ajouterTag(parti.id, tag); await changerStatutEmail(parti.id, 'unsubscribed');
  const attend = await contact({ unconfirmed: true }); await ajouterTag(attend.id, tag);
  const t = async (nom: string) => (await one<{ id: string }>(`select id from tags where name = $1`, [nom]))!.id;
  const inclure = [await t('Liste A')], exclure = [await t('Client A')];
  assert.equal(await compter('email', inclure, exclure), 7);

  const id = await creerBroadcast('email');
  await ecrireTexte(id, { subject: 'News', preview: '', body_md: 'Hi {{first_name|there}}' });
  await ecrireDestinataires(id, inclure, exclure);
  await q(`delete from jobs`);
  assert.ok(await programmer(id, new Date()));
  assert.ok(!(await programmer(id, new Date())), 'un envoi lancé ne se relance pas');
  // Le départ fige la liste ; un contact se désinscrit avant son tour, deux messages étaient en vol quand le serveur s'est arrêté.
  const { lancer } = await import('../src/lib/studio/messages/broadcasts');
  await lancer(id); await lancer(id);
  assert.equal(await nb(`select count(*)::int as n from messages_out where ref_id = $1`, [id]), 7);
  await changerStatutEmail(dedans[0].id, 'unsubscribed');
  await q(`update messages_out set claimed_at = now() - interval '1 hour' where ref_id = $1 and contact_id = any($2::uuid[])`, [id, [dedans[1].id, dedans[2].id]]);
  await envoyerLot(id, 1, 0); await envoyerLot(id, 1, 0);
  await executerTaches();

  const b = (await lireBroadcast(id))!, s = (await chiffres([id])).get(id)!;
  assert.equal(b.status, 'sent');
  assert.equal(Number(b.recipients), 7);
  assert.deepEqual([s.envoyes, s.nonEnvoyes, s.echecs, s.enAttente], [4, 1, 2, 0]);
  for (const c of dedans.slice(3)) assert.equal(pour(c.email!).length, 1);
  for (const c of [...dedans.slice(0, 3), exclu, parti, attend]) assert.equal(pour(c.email!).length, 0);

  // La désinscription se compte sur la newsletter d'où elle vient.
  const m = (await one<{ id: string }>(`select id from messages_out where ref_id = $1 and contact_id = $2`, [id, dedans[3].id]))!;
  await desinscrire(dedans[3].id, m.id, { source: 'essai' });
  assert.equal((await statut(dedans[3].id)).email_status, 'unsubscribed');
  assert.equal((await chiffres([id])).get(id)!.desinscrits, 1);
});

test('un envoi programmé s\'annule, un envoi en cours s\'arrête, un service en panne met l\'envoi en pause', async () => {
  const gens = [];
  for (let k = 0; k < 6; k++) { const c = await contact(); await ajouterTag(c.id, { name: 'Liste B' }); gens.push(c); }
  const tag = (await one<{ id: string }>(`select id from tags where name = 'Liste B'`))!.id;
  const nouveau = async () => { const id = await creerBroadcast('email'); await ecrireTexte(id, { subject: 'B', preview: '', body_md: 'x' }); await ecrireDestinataires(id, [tag], []); return id; };
  const a = await nouveau();
  await programmer(a, new Date(Date.now() + 3600e3));
  assert.ok(await deprogrammer(a));
  await q(`update jobs set run_at = now()`); await executerTaches();
  assert.equal((await lireBroadcast(a))!.status, 'draft');

  const b = await nouveau(), vrai = globalThis.fetch;
  process.env.RESEND_API_KEY = 'essai';
  let appels = 0;
  globalThis.fetch = (async () => { appels++; return new Response('down', { status: 500 }); }) as typeof fetch;
  try {
    await programmer(b, new Date());
    await executerTaches();
    const x = (await lireBroadcast(b))!;
    assert.equal(x.status, 'sending');
    assert.match(x.error!, /500/);
    assert.equal(appels, 5);
    assert.equal((await chiffres([b])).get(b)!.enAttente, 6);
  } finally { globalThis.fetch = vrai; delete process.env.RESEND_API_KEY; }
  await q(`update jobs set run_at = now() where done_at is null`);
  await executerTaches();
  assert.equal((await lireBroadcast(b))!.status, 'sent');
  for (const c of gens) assert.equal(pour(c.email!).length, 1);

  const c = await nouveau();
  await q(`update broadcasts set status = 'scheduled', scheduled_at = now() where id = $1`, [c]);
  await (await import('../src/lib/studio/messages/broadcasts')).lancer(c);
  await arreter(c);
  await executerTaches();
  for (const g of gens) assert.equal(pour(g.email!).length, 1);
});

// ── Les séquences ───────────────────────────────────────────────────────────────────────────────────────────

async function sequence(nom: string, etapes: { delay?: number; subject: string; channel?: 'email' | 'sms'; active?: boolean }[]): Promise<{ id: string; etapes: string[] }> {
  const s = (await one<{ id: string }>(`insert into sequences (name) values ($1) returning id`, [nom]))!, ids: string[] = [];
  for (const [k, e] of etapes.entries()) {
    ids.push((await one<{ id: string }>(`insert into sequence_steps (sequence_id, position, channel, delay_minutes, subject, body_md, active) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [s.id, k, e.channel ?? 'email', e.delay ?? 0, e.subject, `Texte ${e.subject}`, e.active ?? true]))!.id);
  }
  return { id: s.id, etapes: ids };
}
const inscription = async (s: string, c: string) => (await one<{ status: string; next_at: string | null; next_step_id: string | null }>(`select status, next_at, next_step_id from sequence_enrollments where sequence_id = $1 and contact_id = $2`, [s, c]))!;
// Fait venir l'heure de l'étape suivante.
async function avancer(s: string, c: string): Promise<void> {
  await q(`update sequence_enrollments set next_at = date_trunc('milliseconds', now()) where sequence_id = $1 and contact_id = $2 and next_at is not null`, [s, c]);
  const i = await inscription(s, c);
  if (i.next_at) await avancerSequence(s, c, new Date(i.next_at).getTime());
}
const sujets = (c: Contact) => pour(c.email!).map((m) => m.subject);

test('une séquence envoie chaque étape une fois, dans l\'ordre, puis se termine', async () => {
  const s = await sequence('S1', [{ subject: 'Un' }, { subject: 'Coupee', active: false }, { subject: 'Deux', delay: 2880 }]);
  const c = await contact();
  assert.equal(await inscrireSequence(c.id, s.id), true);
  assert.equal(await inscrireSequence(c.id, s.id), false);
  await executerTaches();
  assert.deepEqual(sujets(c), ['Un']);
  const i = await inscription(s.id, c.id);
  assert.equal(i.next_step_id, s.etapes[2]);
  const ecart = new Date(i.next_at!).getTime() - Date.now();
  assert.ok(Math.abs(ecart - 2 * 86400e3) < 3700e3);
  // Une vieille tâche, ou une tâche rejouée, ne fait rien.
  await avancerSequence(s.id, c.id, Date.now());
  assert.deepEqual(sujets(c), ['Un']);
  await avancer(s.id, c.id);
  assert.deepEqual(sujets(c), ['Un', 'Deux']);
  assert.equal((await inscription(s.id, c.id)).status, 'completed');
  assert.equal(await nb(`select count(*)::int as n from events where contact_id = $1 and type = 'sequence.completed'`, [c.id]), 1);

  // Une étape ajoutée à la fin n'atteint ceux qui ont fini que sur demande, et l'étape rallumée au milieu ne revient pas.
  await q(`update sequence_steps set active = true where id = $1`, [s.etapes[1]]);
  await q(`insert into sequence_steps (sequence_id, position, subject, body_md) values ($1, 3, 'Trois', 'x')`, [s.id]);
  await executerTaches();
  assert.equal(await inscrireSequence(c.id, s.id), false);
  assert.deepEqual(sujets(c), ['Un', 'Deux']);
  assert.equal(await aRelancer(s.id), 1);
  await relancerTermines(s.id);
  await executerTaches();
  assert.deepEqual(sujets(c), ['Un', 'Deux', 'Trois']);
  assert.equal(await aRelancer(s.id), 0);
});

test('un désinscrit, un acheteur ou un contact retiré sort de la séquence ; il la reprend sans doublon', async () => {
  const s = await sequence('S2', [{ subject: 'Un' }, { subject: 'Deux', delay: 60 }]);
  const offre = (await one<{ id: string }>(`insert into offers (name) values ('Cours') returning id`))!.id, autre = (await one<{ id: string }>(`insert into offers (name) values ('Autre') returning id`))!.id;
  await q(`update sequences set stop_on_purchase = true, stop_offers = $2::uuid[] where id = $1`, [s.id, [offre]]);
  const [a, b, c] = [await contact(), await contact(), await contact()];
  for (const x of [a, b, c]) await inscrireSequence(x.id, s.id);
  await executerTaches();
  await desinscrire(a.id, null, {});
  await emettre(b.id, 'offer.purchased', { offer_id: autre });
  await emettre(c.id, 'offer.purchased', { offer_id: offre });
  await executerTaches();
  assert.deepEqual([(await inscription(s.id, a.id)).status, (await inscription(s.id, b.id)).status, (await inscription(s.id, c.id)).status], ['stopped', 'active', 'stopped']);
  for (const x of [a, b, c]) await avancer(s.id, x.id);
  assert.deepEqual([sujets(a), sujets(b), sujets(c)], [['Un'], ['Un', 'Deux'], ['Un']]);
  assert.equal(await inscrireSequence(a.id, s.id), false, 'un désinscrit n\'entre pas');
  await sortirSequence(c.id, s.id);
  assert.equal(await inscrireSequence(c.id, s.id), true);
  await avancer(s.id, c.id);
  assert.deepEqual(sujets(c), ['Un', 'Deux']);
});

test('sans adresse postale, une séquence attend au lieu de sauter ses messages', async () => {
  const s = await sequence('S3', [{ subject: 'Un' }]), c = await contact();
  await ecrireExpediteur({ nom: '', email: '', repondre_a: '', adresse_postale: '' });
  await inscrireSequence(c.id, s.id);
  await executerTaches();
  assert.deepEqual([sujets(c).length, (await inscription(s.id, c.id)).status], [0, 'active']);
  await ecrireExpediteur({ nom: '', email: '', repondre_a: '', adresse_postale: '1 Main Street' });
  await avancer(s.id, c.id);
  assert.deepEqual(sujets(c), ['Un']);
});

test('la double confirmation : rien avant le bouton, puis la séquence du formulaire', async () => {
  const s = await sequence('S4', [{ subject: 'Bienvenue' }]), c = await contact({ unconfirmed: true, prenom: 'Zoé' });
  await emettre(c.id, 'form.submitted', { double_optin: true, sequence: s.id });
  await executerTaches();
  assert.deepEqual(sujets(c), ['Confirm your email address']);
  assert.ok(pour(c.email!)[0].html!.includes(`https://studio.example.com/e/confirmer/${c.token}`));
  assert.equal(await nb(`select count(*)::int as n from sequence_enrollments where contact_id = $1`, [c.id]), 0);
  await confirmer(c.id, { source: 'essai' });
  await executerTaches();
  assert.equal((await statut(c.id)).email_status, 'active');
  assert.deepEqual(sujets(c), ['Confirm your email address', 'Bienvenue']);
  await confirmer(c.id, {});
  await executerTaches();
  assert.equal(sujets(c).length, 2);

  // Une séquence lancée ailleurs avant la confirmation attend elle aussi.
  const d = await contact({ unconfirmed: true });
  await inscrireSequence(d.id, s.id);
  await executerTaches();
  assert.equal(sujets(d).length, 0);
  await changerStatutEmail(d.id, 'active');
  await executerTaches();
  assert.deepEqual(sujets(d), ['Bienvenue']);
});

// ── Les SMS ─────────────────────────────────────────────────────────────────────────────────────────────────

test('la taille d\'un SMS, en GSM-7 et en UCS-2', () => {
  const t = (s: string) => { const x = taille(s); return [x.encodage, x.caracteres, x.segments]; };
  assert.deepEqual(t(''), ['GSM-7', 0, 0]);
  assert.deepEqual(t('a'.repeat(160)), ['GSM-7', 160, 1]);
  assert.deepEqual(t('a'.repeat(161)), ['GSM-7', 161, 2]);
  assert.deepEqual(t('a'.repeat(306)), ['GSM-7', 306, 2]);
  assert.deepEqual(t('a'.repeat(307)), ['GSM-7', 307, 3]);
  assert.deepEqual(t('€'.repeat(80)), ['GSM-7', 160, 1]);
  // Un caractère double ne se coupe pas : 152 + « € » passe au segment suivant.
  assert.deepEqual(t(`${'a'.repeat(152)}€${'a'.repeat(152)}`), ['GSM-7', 306, 3]);
  assert.deepEqual(t('é'.repeat(160)), ['GSM-7', 160, 1]);
  assert.deepEqual(t('ê'.repeat(70)), ['UCS-2', 70, 1]);
  assert.deepEqual(t('ê'.repeat(71)), ['UCS-2', 71, 2]);
  assert.deepEqual(t('😀'.repeat(35)), ['UCS-2', 70, 1]);
  assert.deepEqual(t('😀'.repeat(67)), ['UCS-2', 134, 3]);
  assert.equal(lisser('“Hi” – it’s…'), '"Hi" - it\'s...');
  assert.equal(avecMention('Hi', 'en', null), 'Hi\nReply STOP to opt out');
  assert.equal(avecMention('Hi, STOP to end', 'en', null), 'Hi, STOP to end');
});

test('le pays d\'un numéro ne se devine pas', () => {
  const p = (t: string) => lieuDe(t).pays;
  assert.deepEqual([p('+33612345678'), p('+14155550100'), p('+15145550100'), p('+18765550100'), p('+18005550100'), p('+262692000000'), p('+262639000000'), p('+9991234567')],
    ['FR', 'US', 'CA', 'JM', null, 'RE', 'YT', null]);
  for (const t of ['+33612345678', '+14155550100', '+61412345678']) for (const z of lieuDe(t).zones) enLocal(new Date(), z);
  assert.ok(PAYS.length > 100 && new Set(PAYS).size === PAYS.length);
});

test('un SMS de marketing attend les heures permises chez le destinataire', () => {
  const ou = (tel: string, t: string, site = 'UTC') => ouverturePour(tel, HEURES_DEFAUT, site, new Date(t)).toISOString();
  const FR = '+33612345678';
  assert.equal(ou(FR, '2026-12-16T12:00:00Z'), '2026-12-16T12:00:00.000Z');
  assert.equal(ou(FR, '2026-12-16T20:29:00Z'), '2026-12-16T20:29:00.000Z');
  assert.equal(ou(FR, '2026-12-16T20:30:00Z'), '2026-12-17T07:00:00.000Z');
  // Samedi 21 h 45 : pas dimanche, lundi à 8 h.
  assert.equal(ou(FR, '2026-12-19T20:45:00Z'), '2026-12-21T07:00:00.000Z');
  // Noël (vendredi) : samedi.
  assert.equal(ou(FR, '2026-12-25T10:00:00Z'), '2026-12-26T07:00:00.000Z');
  // Le week-end du passage à l'heure d'été, puis la veille du lundi de Pâques.
  assert.equal(ou(FR, '2026-03-28T21:00:00Z'), '2026-03-30T06:00:00.000Z');
  assert.equal(ou(FR, '2026-04-04T20:00:00Z'), '2026-04-07T06:00:00.000Z');
  // États-Unis : permis des deux côtés du pays, de 11 h à 21 h à New York.
  assert.equal(ou('+14155550100', '2026-12-16T14:00:00Z'), '2026-12-16T16:00:00.000Z');
  assert.equal(ou('+14155550100', '2026-12-17T02:30:00Z'), '2026-12-17T16:00:00.000Z');
  // Allemagne, sans règle à elle : la règle générale (9 h à 20 h, du lundi au samedi), à l'heure de Berlin.
  assert.equal(ou('+4915112345678', '2026-12-16T07:30:00Z'), '2026-12-16T08:00:00.000Z');
  assert.equal(ou('+4915112345678', '2026-12-16T19:30:00Z'), '2026-12-17T08:00:00.000Z');
  // Un numéro sans pays connu : la règle générale, à l'heure du site ; jamais celle de la France ni des États-Unis.
  assert.equal(ou('+18005550100', '2026-12-16T08:30:00Z'), '2026-12-16T09:00:00.000Z');
  assert.equal(ou('+18005550100', '2026-12-16T08:30:00Z', 'Asia/Tokyo'), '2026-12-16T08:30:00.000Z');
  assert.deepEqual([[2026, 4, 6], [2026, 5, 14], [2026, 5, 25], [2026, 7, 14], [2026, 7, 15]].map(([a, m, j]) => ferieFrancais({ a, m, j })), [true, true, true, true, false]);
});

test('la signature de Twilio suit leur documentation', () => {
  const p = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' };
  assert.equal(signature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', Object.entries(p)), 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
  assert.notEqual(signature('12345', 'https://mycompany.com/myapp.php?foo=1', Object.entries(p)), 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
});

test('avec un compte Twilio : l\'appel envoyé, le refus après un STOP, et la signature des appels reçus', async () => {
  const c = await contact({ phone: '+14155550177', sms: true }), vrai = globalThis.fetch, avant = await lireExpediteurSms();
  process.env.TWILIO_ACCOUNT_SID = `AC${'0'.repeat(32)}`;
  process.env.TWILIO_AUTH_TOKEN = 'essai';
  await ecrireExpediteurSms({ mode: 'numero', numero: '+14155550100', nom: '', service: '', reponses: true });
  const appels: { url: string; corps: URLSearchParams }[] = [];
  let reponse = () => Response.json({ sid: 'SMtw1', num_segments: '1' }, { status: 201 });
  globalThis.fetch = (async (url: string, o: RequestInit) => { appels.push({ url: String(url), corps: o.body as URLSearchParams }); return reponse(); }) as typeof fetch;
  try {
    const r = await envoyerSmsAuContact(c.id, { body: 'Promo', kind: 'automation' });
    assert.equal(r.statut, 'sent');
    assert.equal(appels[0].url, `https://api.twilio.com/2010-04-01/Accounts/AC${'0'.repeat(32)}/Messages.json`);
    assert.deepEqual(Object.fromEntries(appels[0].corps), { To: '+14155550177', Body: 'Promo\nReply STOP to opt out', From: '+14155550100', StatusCallback: `https://studio.example.com/api/studio/twilio/statut?m=${r.messageId}` });
    reponse = () => Response.json({ code: 21610, message: 'Attempt to send to unsubscribed recipient' }, { status: 400 });
    assert.equal((await envoyerSmsAuContact(c.id, { body: 'Promo', kind: 'automation' })).statut, 'failed');
    assert.equal((await statut(c.id)).sms_status, 'opted_out');

    // Derrière un proxy, l'adresse vue par le serveur n'est pas celle que Twilio a signée : c'est SITE_URL qui compte.
    const corps = { MessageSid: 'SMe1', From: '+14155550177', Body: 'Hi & bye' };
    const appel = (sig: string, chemin = '/api/studio/twilio/statut?m=1') => new Request(`http://127.0.0.1:3000${chemin}`, { method: 'POST', body: new URLSearchParams(corps), headers: { 'X-Twilio-Signature': sig } });
    const bonne = signature('essai', 'https://studio.example.com/api/studio/twilio/statut?m=1', Object.entries(corps));
    assert.equal((await lireAppel(appel(bonne)))?.params.get('Body'), 'Hi & bye');
    assert.equal(await lireAppel(appel(bonne, '/api/studio/twilio/statut?m=2')), null);
    assert.equal(await lireAppel(appel(signature('autre', 'https://studio.example.com/api/studio/twilio/statut?m=1', Object.entries(corps)))), null);
  } finally {
    globalThis.fetch = vrai; delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_AUTH_TOKEN;
    await ecrireExpediteurSms(avant);
  }
});

test('STOP, START et HELP, en anglais et en français, seulement quand le message ne dit que cela', () => {
  for (const s of ['STOP', ' stop. ', 'Unsubscribe', 'ARRÊT', 'arrêter', 'Désabonner', 'Stop SMS']) assert.equal(lireMot(s)?.mot, 'STOP', s);
  for (const s of ['start', 'UNSTOP', 'Reprendre']) assert.equal(lireMot(s)?.mot, 'START', s);
  for (const s of ['help', 'Aide !']) assert.equal(lireMot(s)?.mot, 'HELP', s);
  for (const s of ['Can you stop by tomorrow?', 'oui', 'yes', 'arrête de rêver', '']) assert.equal(lireMot(s), null, s);
});

test('un SMS de marketing ne va qu\'à ceux qui ont donné leur accord, avec la désinscription', async () => {
  const oui = await contact({ phone: '+33600000001', sms: true, prenom: 'Léa' }), sans = await contact({ phone: '+33600000002' });
  const m = { body: 'Hi {{first_name|there}}', kind: 'automation' as const };
  assert.equal((await envoyerSmsAuContact(sans.id, m)).statut, 'skipped');
  assert.equal((await envoyerSmsAuContact(sans.id, { ...m, kind: 'transactional' })).statut, 'sent');
  assert.equal((await envoyerSmsAuContact(oui.id, { ...m, cle: 'sms-1' })).statut, 'sent');
  assert.equal((await envoyerSmsAuContact(oui.id, { ...m, cle: 'sms-1' })).statut, 'sent');
  assert.deepEqual(pour('+33600000001').map((x) => x.body), ['Hi Léa\nRépondez STOP pour vous désinscrire']);
  assert.deepEqual(pour('+33600000002').map((x) => x.body), ['Hi there']);
  // Un expéditeur alphanumérique ne reçoit pas de réponse : un lien court.
  const avant = await lireExpediteurSms();
  await ecrireExpediteurSms({ mode: 'nom', numero: '', nom: 'ATELIER', service: '', reponses: false });
  await envoyerSmsAuContact(oui.id, { ...m, cle: 'sms-2' });
  assert.match(pour('+33600000001').at(-1)!.body!, /https:\/\/studio\.example\.com\/e\/s\/[A-Za-z0-9]{9}$/);
  await ecrireExpediteurSms(avant);
});

test('hors des heures, un SMS attend ; un STOP reçu entre-temps l\'annule', async () => {
  const a = await contact({ phone: '+33600000011', sms: true }), b = await contact({ phone: '+33600000012', sms: true });
  await ecrireHeures(FERME());
  for (const c of [a, b]) {
    const r = await envoyerSmsAuContact(c.id, { body: 'Promo', kind: 'automation', cle: `att:${c.id}` });
    assert.match(r.raison!, /^waits until/);
  }
  assert.equal(await nb(`select count(*)::int as n from jobs where kind = 'sms.envoyer' and done_at is null and run_at > now()`, []), 2);
  assert.equal(partis().length, 0);
  await recevoir(new URLSearchParams({ MessageSid: 'SMstop1', From: '+33600000012', To: '+33700000000', Body: 'stop' }));
  await ecrireHeures(OUVERT);
  await q(`update jobs set run_at = now() where done_at is null`);
  await executerTaches();
  assert.equal(pour('+33600000011').length, 1);
  assert.equal(pour('+33600000012').length, 0);
});

test('un SMS reçu : un fil, pas de doublon, STOP immédiat pour toutes les fiches du numéro', async () => {
  const p = (sid: string, Body: string, From = '+33600000021', plus = {}) => new URLSearchParams({ MessageSid: sid, From, To: '+33700000000', Body, ...plus });
  assert.equal(await recevoir(p('SM1', 'Bonjour')), null);
  assert.equal(await recevoir(p('SM1', 'Bonjour')), null);
  const c = (await one<{ id: string; sms_status: string; source: string }>(`select id, sms_status, source from contacts where phone = '+33600000021'`))!;
  assert.deepEqual([c.sms_status, c.source], ['none', 'sms']);
  assert.equal(await nb(`select count(*)::int as n from messages_in where contact_id = $1`, [c.id]), 1);
  assert.equal(await nb(`select count(*)::int as n from events where contact_id = $1 and type = 'sms.received'`, [c.id]), 1);
  assert.equal((await envoyerSmsAuContact(c.id, { body: 'Promo', kind: 'automation' })).statut, 'skipped');
  assert.equal((await envoyerSmsAuContact(c.id, { body: 'Bonjour !', kind: 'reply' })).statut, 'sent');

  const double = await contact({ phone: '+33600000021', sms: true });
  assert.match((await recevoir(p('SM2', 'Arrêt')))!, /REPRENDRE/);
  assert.equal((await statut(c.id)).sms_status, 'opted_out');
  assert.equal((await statut(double.id)).sms_status, 'opted_out');
  assert.equal((await envoyerSmsAuContact(double.id, { body: 'x', kind: 'reply' })).statut, 'skipped');
  // Un STOP rejoué après un START ne désinscrit pas une seconde fois ; Twilio a déjà répondu lui-même à START.
  assert.equal(await recevoir(p('SM3', 'START')), null);
  await recevoir(p('SM2', 'Arrêt'));
  assert.equal((await statut(double.id)).sms_status, 'opted_in');
  await recevoir(p('SM4', 'basta', '+33600000021', { OptOutType: 'STOP' }));
  assert.equal((await statut(double.id)).sms_status, 'opted_out');
});

test('l\'état d\'un SMS ne revient jamais en arrière', async () => {
  const c = await contact({ phone: '+33600000031', sms: true });
  const { messageId } = await envoyerSmsAuContact(c.id, { body: 'x', kind: 'transactional' });
  const etat = (s: string, code?: string) => noterStatut(messageId, new URLSearchParams({ MessageSid: 'SMx1', MessageStatus: s, ...(code ? { ErrorCode: code } : {}) }));
  const lire = async () => (await one<{ status: string }>(`select status from messages_out where id = $1`, [messageId]))!.status;
  await etat('delivered'); await etat('sent'); await etat('failed', '30003');
  assert.equal(await lire(), 'delivered');
  const r = await envoyerSmsAuContact(c.id, { body: 'y', kind: 'transactional' });
  await noterStatut(r.messageId, new URLSearchParams({ MessageSid: 'SMx2', MessageStatus: 'undelivered', ErrorCode: '21610' }));
  assert.equal((await statut(c.id)).sms_status, 'opted_out');
});

test('un envoi SMS n\'écrit qu\'une fois à un numéro partagé, et finit à l\'ouverture', async () => {
  await ecrireHeures(FERME());
  const a = await contact({ phone: '+33600000041', sms: true }), b = await contact({ phone: '+33600000041', sms: true });
  for (const c of [a, b]) await ajouterTag(c.id, { name: 'SMS A' });
  const tag = (await one<{ id: string }>(`select id from tags where name = 'SMS A'`))!.id;
  assert.equal(await compter('sms', [tag], []), 1);
  const id = await creerBroadcast('sms');
  await ecrireTexte(id, { subject: '', preview: '', body_md: 'Promo' });
  await ecrireDestinataires(id, [tag], []);
  await programmer(id, new Date());
  await executerTaches();
  const avant = (await lireBroadcast(id))!, s = (await chiffres([id])).get(id)!;
  assert.deepEqual([avant.status, s.retenus, partis().length], ['sending', 1, 0]);
  await ecrireHeures(OUVERT);
  await q(`update messages_out set hold_until = now() where ref_id = $1`, [id]);
  await q(`update jobs set run_at = now() where done_at is null`);
  await executerTaches();
  assert.equal(pour('+33600000041').length, 1);
  assert.equal((await lireBroadcast(id))!.status, 'sent');
});
