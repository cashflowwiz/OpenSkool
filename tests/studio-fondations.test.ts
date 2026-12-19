// Les fondations du studio : contacts, tags, journal, tâches différées. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { enregistrerContact, ajouterTag, retirerTag, normaliserTelephone, changerStatutSms, chercherContacts } from '../src/lib/studio/contacts';
import { journal } from '../src/lib/studio/evenements';
import { executerTaches, planifier } from '../src/lib/studio/taches';
import { enCentimes, montant } from '../src/lib/studio/argent';

test('un contact se crée une fois par e-mail, puis se complète sans perdre ce qu\'on sait', async () => {
  const a = await enregistrerContact({ email: 'Lea@Example.com', first_name: 'Léa', source: 'optin' });
  assert.equal(a.cree, true);
  assert.equal(a.contact.email, 'lea@example.com');
  const b = await enregistrerContact({ email: 'lea@example.com', first_name: '', last_name: 'Martin', fields: { ville: 'Lyon' } });
  assert.equal(b.cree, false);
  assert.equal(b.contact.id, a.contact.id);
  assert.equal(b.contact.first_name, 'Léa');
  assert.equal(b.contact.last_name, 'Martin');
  assert.equal(b.contact.fields.ville, 'Lyon');
  const types = (await journal(a.contact.id)).map((e) => e.type);
  assert.deepEqual(types.sort(), ['contact.created', 'contact.updated']);
});

test('un tag ne s\'ajoute et ne s\'émet qu\'une fois', async () => {
  const { contact } = await enregistrerContact({ email: 'hugo@example.com' });
  assert.equal(await ajouterTag(contact.id, { name: 'Lead' }), true);
  assert.equal(await ajouterTag(contact.id, { name: 'Lead' }), false);
  const t = await one<{ id: string }>(`select id from tags where name = 'Lead'`);
  assert.equal(await retirerTag(contact.id, t!.id), true);
  const types = (await journal(contact.id)).map((e) => e.type);
  assert.equal(types.filter((x) => x === 'tag.added').length, 1);
  assert.equal(types.filter((x) => x === 'tag.removed').length, 1);
  const r = await chercherContacts({ texte: 'hugo' });
  assert.equal(r.total, 1);
});

test('un téléphone sans indicatif n\'est accepté qu\'avec le pays choisi', () => {
  assert.equal(normaliserTelephone('06 12 34 56 78'), null);
  assert.equal(normaliserTelephone('06 12 34 56 78', '33'), '+33612345678');
  assert.equal(normaliserTelephone('0033 6 12 34 56 78'), '+33612345678');
  assert.equal(normaliserTelephone('+1 (415) 555-0100'), '+14155550100');
  assert.equal(normaliserTelephone('abc'), null);
});

test('l\'accord SMS garde sa preuve', async () => {
  const { contact } = await enregistrerContact({ phone: '+33612345678', first_name: 'Inès' });
  await changerStatutSms(contact.id, 'opted_in', { wording: 'I agree to receive SMS.', source: 'optin', ip: '1.2.3.4' });
  const c = await one<{ status: string; ip_hash: string }>(`select status, ip_hash from consents where contact_id = $1`, [contact.id]);
  assert.equal(c!.status, 'opted_in');
  assert.notEqual(c!.ip_hash, '1.2.3.4');
});

test('les événements passent à chaque module, chacun dans sa tâche', async () => {
  await q(`delete from jobs`);
  await enregistrerContact({ email: 'jade@example.com' });
  const r = await executerTaches();
  assert.equal(r.echecs, 0);
  // une diffusion + une tâche par module qui écoute (automatisations, webhooks, messages, affiliation, ventes)
  assert.equal(r.faites, 6);
  const reste = await one<{ n: number }>(`select count(*)::int as n from jobs where done_at is null`);
  assert.equal(Number(reste!.n), 0);
});

test('une tâche à clé se replanifie au lieu de se doubler, une tâche inconnue est refusée', async () => {
  await q(`delete from jobs`);
  const plus = new Date(Date.now() + 3600e3);
  await planifier('evenement.ecouter', { id: 1, module: 'aucun' }, plus, 'cle-essai');
  await planifier('evenement.ecouter', { id: 2, module: 'aucun' }, plus, 'cle-essai');
  const n = await one<{ n: number }>(`select count(*)::int as n from jobs where cle = 'cle-essai'`);
  assert.equal(Number(n!.n), 1);
  await assert.rejects(planifier('inconnu.rien', {}));
});

test('les montants restent en centimes entiers', () => {
  assert.equal(enCentimes('49'), 4900);
  assert.equal(enCentimes('49,5'), 4950);
  assert.equal(enCentimes('0.07'), 7);
  assert.equal(enCentimes('1.234'), null);
  assert.equal(montant(4900, 'USD'), '$49');
  assert.equal(montant(4950, 'EUR'), '€49.50');
});

test('une tâche qui se replanifie sous sa propre clé garde sa suite', async () => {
  await q(`delete from jobs`);
  const { taches } = await import('../src/lib/studio/affiliation/taches');
  const plusTard = new Date(Date.now() + 3600e3);
  (taches as Record<string, () => Promise<void>>).essai_suite = () => planifier('affiliation.essai_suite', { tour: 2 }, plusTard, 'cle-suite');
  await planifier('affiliation.essai_suite', { tour: 1 }, new Date(Date.now() - 1000), 'cle-suite');
  assert.equal((await executerTaches()).faites, 1);
  const l = await q<{ payload: { tour: number }; done_at: string | null }>(`select payload, done_at from jobs where cle = 'cle-suite'`);
  assert.equal(l.length, 1);
  assert.equal(l[0].done_at, null);
  assert.equal(l[0].payload.tour, 2);
});

test('tâches : qui arrive pendant un tour attend sa fin, et sa tâche est faite au retour', async () => {
  await planifier('evenement.diffuser', { id: 0 });
  const premier = executerTaches();
  await planifier('evenement.diffuser', { id: 0 });
  await executerTaches();
  await premier;
  assert.equal((await q(`select 1 from jobs where done_at is null and run_at <= now()`)).length, 0);
});

test('tâches : sur un hébergeur qui s\'endort, elles ne passent seules que si /api/cron a son secret', async () => {
  const { passentSeules, secretCron } = await import('../src/lib/studio/taches');
  const avant = { ...process.env };
  const avec = (vars: Record<string, string>) => { for (const k of ['VERCEL', 'AWS_LAMBDA_FUNCTION_NAME', 'STUDIO_TACHES', 'CRON_SECRET']) delete process.env[k]; Object.assign(process.env, vars); return passentSeules(); };
  try {
    assert.equal(avec({}), true);
    assert.equal(avec({ STUDIO_TACHES: 'off' }), false);
    assert.equal(avec({ VERCEL: '1' }), false);
    assert.equal(avec({ VERCEL: '1', CRON_SECRET: '{RANDOM_HEX_32}' }), false);
    assert.equal(secretCron(), undefined);
    assert.equal(avec({ VERCEL: '1', CRON_SECRET: ' un-secret ' }), true);
    assert.equal(secretCron(), 'un-secret');
  } finally { for (const k of ['VERCEL', 'AWS_LAMBDA_FUNCTION_NAME', 'STUDIO_TACHES', 'CRON_SECRET']) { if (avant[k] === undefined) delete process.env[k]; else process.env[k] = avant[k]; } }
});

test('base : un instant passé en texte garde ses microsecondes', async () => {
  const t = '2026-12-17 08:21:44.373456+00';
  assert.equal((await one<{ t: string }>(`select to_char($1::timestamptz at time zone 'UTC', 'HH24:MI:SS.US') as t`, [t]))!.t, '08:21:44.373456');
});
