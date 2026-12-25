// Les fondations du studio : contacts, tags, journal, tâches différées. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { enregistrerContact, ajouterTag, retirerTag, changerStatutSms, chercherContacts } from '../src/lib/studio/contacts';
import { normaliserTelephone, telephoneImporte } from '../src/lib/studio/telephone';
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
  for (const v of ['abc', 'At work: 06 12 34 56 78', '', null, 33612345678]) assert.equal(normaliserTelephone(v, 'FR'), null, String(v));
  assert.deepEqual(['06 12 34 56', '06 12 34 56 78 90'].map((v) => normaliserTelephone(v, 'FR')), [null, null], 'trop court, trop long');
});

test('chaque pays écrit ses numéros à sa façon', () => {
  const cas: [string, string, string][] = [
    ['CI', '07 01 23 45 67', '+2250701234567'], ['BJ', '01 95 12 34 56', '+2290195123456'], ['CG', '06 123 4567', '+242061234567'], ['IT', '06 1234 5678', '+390612345678'], // le zéro reste
    ['DO', '(809) 234-5678', '+18092345678'], ['JM', '876 210 1234', '+18762101234'], ['RU', '8 (912) 345-67-89', '+79123456789'], ['HU', '06 20 123 4567', '+36201234567'],
    ['FR', '612345678', '+33612345678'], ['FR', '33612345678', '+33612345678'], ['DE', '4915123456789', '+4915123456789'], ['+1', '415 555 0100', '+14155550100'], ['+999', '415 555 0100', ''],
    ['+7', '8 (912) 345-67-89', '+79123456789'], ['+ 33', '06 12 34 56 78', '+33612345678'], ['0033', '06 12 34 56 78', '+33612345678'], ['+1 809', '234-5678', ''],
  ];
  for (const [pays, ecrit, attendu] of cas) assert.equal(normaliserTelephone(ecrit, pays) ?? '', attendu, `${pays} ${ecrit}`);
});

test('un numéro venu d\'ailleurs a pu perdre son « + »', () => {
  const cas: [string, string | null, string | null][] = [
    ['33612345678', null, '+33612345678'], ['33612345678', 'FR', '+33612345678'], ['+33612345678', null, '+33612345678'], ['41791234567', 'FR', '+41791234567'], ['2250701234567', null, '+2250701234567'],
    ['4155550101', 'US', '+14155550101'], ['13812345678', 'CN', '+8613812345678'], ['0612345678', 'FR', '+33612345678'], ['0612345678', null, null], ['4155550101', null, null],
    ['4798765432', null, null], ['4798765432', 'US', null], ['4798765432', 'NO', '+4798765432'], // en Norvège, ou dans l'Arkansas
  ];
  for (const [ecrit, pays, attendu] of cas) assert.equal(telephoneImporte(ecrit, pays), attendu, `${ecrit} ${pays}`);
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
