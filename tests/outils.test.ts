// Ce que le site ouvre : l'espace membre seul, ou tout le studio ; et le repos du passage régulier. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { DEPART } from '../src/lib/edition';
import { accueilAdmin, ecrireOutils, estOutils, outils, studioOuvert } from '../src/lib/outils';
import { passage, planifier, reveiller } from '../src/lib/studio/taches';
import { enregistrerContact, reprendreMembres } from '../src/lib/studio/contacts';
import { offrirAcces } from '../src/lib/paiements/commandes';
import { REF_TOUT } from '../src/lib/paiements/acces';
import { creerUtilisateur } from '../src/lib/comptes';

// Une tâche posée sans passer par planifier(), comme le ferait un autre processus.
const poser = () => q(`insert into jobs (kind, payload) values ('evenement.inconnue', '{}')`);
const enAttente = async () => (await one<{ n: number }>(`select count(*)::int as n from jobs where done_at is null`))!.n;

test('sans choix, un site suit le départ de son édition', async () => {
  assert.equal(await outils(), DEPART);
});

test('le choix se garde, et décide de la première page de l\'administration', async () => {
  await ecrireOutils('communaute');
  assert.equal(await studioOuvert(), false);
  assert.equal(await accueilAdmin(), '/admin');
  await ecrireOutils('tout');
  assert.equal(await studioOuvert(), true);
  assert.equal(await accueilAdmin(), '/studio');
});

test('une valeur inconnue n\'est pas un choix', async () => {
  assert.equal(estOutils('autre'), false);
  assert.equal(estOutils(null), false);
  await q(`update meta set valeur = '{"ouverts":"autre"}' where cle = 'studio_outils'`);
  assert.equal(await outils(), DEPART);
});

test('l\'espace membre seul laisse la base dormir, sans rien perdre', async () => {
  await ecrireOutils('communaute');
  reveiller();
  await passage();
  await poser();
  await passage();
  assert.equal(await enAttente(), 1, 'au repos, le passage ne regarde pas la base');
  reveiller();
  await passage();
  assert.equal(await enAttente(), 0, 'réveillé, il la traite');
});

test('une tâche planifiée réveille le passage', async () => {
  await ecrireOutils('communaute');
  reveiller();
  await passage();
  await planifier('evenement.inconnue', {}, new Date(Date.now() + 3600e3), 'essai');
  await poser();
  await passage();
  assert.equal(await enAttente(), 1, 'la tâche du moment est traitée, celle de plus tard attend');
  await poser();
  await passage();
  assert.equal(await enAttente(), 1, 'tant qu\'une tâche attend, le passage ne se repose pas');
  await q(`delete from jobs`);
});

test('tout ouvert, le passage ne se repose jamais', async () => {
  await ecrireOutils('tout');
  reveiller();
  await passage();
  await poser();
  await passage();
  assert.equal(await enAttente(), 0);
});

// ── Les membres et les contacts ──
const fiche = (email: string) => one<{ first_name: string | null; last_name: string | null; email_status: string; user_id: string | null; source: string | null }>(
  `select first_name, last_name, email_status, user_id, source from contacts where email = $1`, [email]);

test('ouvrir tout le studio verse les membres dans les contacts, sans rien déclencher', async () => {
  await ecrireOutils('communaute');
  await q(`delete from jobs`);
  for (const [email, nom] of [['mia@example.com', 'Mia Torres Vega'], ['sol@example.com', 'Sol']]) {
    await offrirAcces(email, REF_TOUT, 'The full members area');
    await q(`update users set name = $2 where email = $1`, [email, nom]);
  }
  await q(`update users set email_notifications = false where email = 'sol@example.com'`);
  // Une adresse tapée sur un lien d'invitation, jamais vérifiée, et le formateur : ni l'une ni l'autre n'est un membre.
  await creerUtilisateur('never-checked@example.com', null);
  const chef = await creerUtilisateur('owner@example.com', 'Owner'); await q(`update users set is_admin = true where id = $1`, [chef.id]);
  assert.equal(await fiche('mia@example.com'), null, 'l\'espace membre seul ne crée pas de contact');

  assert.equal(await reprendreMembres(), 2);
  const mia = (await fiche('mia@example.com'))!;
  assert.deepEqual([mia.first_name, mia.last_name, mia.email_status, mia.source], ['Mia', 'Torres Vega', 'active', 'member']);
  assert.ok(mia.user_id);
  const sol = (await fiche('sol@example.com'))!;
  assert.deepEqual([sol.first_name, sol.last_name, sol.email_status], ['Sol', null, 'unsubscribed'], 'son refus des e-mails est gardé');
  assert.equal(await fiche('never-checked@example.com'), null);
  assert.equal(await fiche('owner@example.com'), null);
  assert.equal((await one<{ n: number }>(`select count(*)::int as n from jobs`))!.n, 0, 'aucune automatisation n\'est déclenchée');
  assert.equal(await reprendreMembres(), 0, 'une deuxième fois n\'ajoute rien');
});

test('un contact déjà connu est relié à son compte, jamais doublé', async () => {
  await ecrireOutils('communaute');
  await enregistrerContact({ email: 'kim@example.com', first_name: 'Kim' });
  await offrirAcces('kim@example.com', REF_TOUT, 'The full members area');
  assert.equal(await reprendreMembres(), 0);
  assert.ok((await fiche('kim@example.com'))!.user_id);
});

test('tout ouvert, un nouveau membre devient un contact', async () => {
  await ecrireOutils('tout');
  await offrirAcces('noa@example.com', REF_TOUT, 'The full members area');
  const noa = (await fiche('noa@example.com'))!;
  assert.ok(noa.user_id);
  assert.equal(noa.source, 'member');
});
