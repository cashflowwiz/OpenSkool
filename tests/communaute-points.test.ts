// Les points, les niveaux, le classement et les messages privés. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { appliquerCommande } from '../src/lib/paiements/commandes';
import { commande } from './fabrique';
import { niveauDe, avantNiveauSuivant, pointsDe, classement, repartition, nomsNiveaux, enregistrerNomsNiveaux } from '../src/lib/points';
import { peutEchanger, ecrire, fil, conversations, nonLus } from '../src/lib/messages';

const id = async (email: string) => (await q<{ id: string }>(`select id from users where email = $1`, [email]))[0].id;

async function preparer() {
  await q(`insert into products (slug, title, payment_ref, published) values ('pts', 'Pts', 'prod_pts', true) on conflict (slug) do nothing`);
  for (const e of ['ana@example.com', 'bob@example.com', 'cyd@example.com']) {
    await appliquerCommande(commande({ email: e, prenom: e.slice(0, 3), produit: 'prod_pts', debut: new Date(Date.now() - 40 * 86400e3), paiements: 2 }), true);
  }
  await q(`insert into users (email, unsubscribe_token) values ('sans-acces@example.com', 'x-sans') on conflict do nothing`);
}

test('les seuils des niveaux sont ceux de Skool', () => {
  assert.equal(niveauDe(0), 1);
  assert.equal(niveauDe(4), 1);
  assert.equal(niveauDe(5), 2);
  assert.equal(niveauDe(65), 4);
  assert.equal(niveauDe(33015), 9);
  assert.equal(avantNiveauSuivant(3), 2);
  assert.equal(avantNiveauSuivant(40000), null);
});

test('un pouce reçu d\'un autre vaut un point ; le sien et ceux des publications masquées ne comptent pas', async () => {
  await preparer();
  const [ana, bob, cyd] = await Promise.all(['ana@example.com', 'bob@example.com', 'cyd@example.com'].map(id));
  const [d] = await q<{ id: string }>(`insert into discussions (user_id, titre) values ($1, 'Bonjour') returning id`, [ana]);
  const [cachee] = await q<{ id: string }>(`insert into discussions (user_id, titre, hidden_at) values ($1, 'Masquée', now()) returning id`, [ana]);
  await q(`insert into communaute_votes (user_id, cible) values ($1, $4), ($2, $4), ($3, $4), ($2, $5)`, [ana, bob, cyd, d.id, cachee.id]);
  // Un pouce ancien : compte depuis le début, pas sur 7 jours.
  const [r] = await q<{ id: string }>(`insert into discussion_reponses (discussion_id, user_id, corps) values ($1, $2, 'Salut') returning id`, [d.id, bob]);
  await q(`insert into communaute_votes (user_id, cible, created_at) values ($1, $2, now() - interval '20 days')`, [ana, r.id]);
  const p = await pointsDe([ana, bob, cyd]);
  assert.equal(p.get(ana), 2);
  assert.equal(p.get(bob), 1);
  assert.equal(p.get(cyd), 0);
  const sept = await classement(7);
  assert.deepEqual(sept.map((x) => x.id), [ana]);
  const trente = await classement(30);
  assert.deepEqual(trente.map((x) => [x.id, x.points]), [[ana, 2], [bob, 1]]);
  const parts = await repartition();
  assert.equal(Math.round(parts.reduce((a, b) => a + b, 0) * 1000), 1000);
});

test('les noms des niveaux se règlent et se bornent à neuf', async () => {
  await enregistrerNomsNiveaux(['Débutant', '  Habitué  ', ...Array(12).fill('x')]);
  const n = await nomsNiveaux();
  assert.equal(n.length, 9);
  assert.equal(n[0], 'Débutant');
  assert.equal(n[1], 'Habitué');
});

test('les messages privés : réservés aux membres, une conversation par paire, non-lus comptés', async () => {
  await preparer();
  const [ana, bob] = await Promise.all(['ana@example.com', 'bob@example.com'].map(id));
  assert.equal(await peutEchanger(ana), true);
  assert.equal(await peutEchanger(await id('sans-acces@example.com')), false);
  await ecrire(ana, bob, 'Salut Bob');
  await ecrire(bob, ana, 'Salut Ana');
  await ecrire(ana, bob, 'Ça va ?');
  assert.equal((await q(`select 1 from conversations where (a = $1 and b = $2) or (a = $2 and b = $1)`, [ana, bob])).length, 1);
  // Bob a répondu : le premier message d'Ana est lu, seul le dernier attend.
  assert.equal(await nonLus(bob), 1);
  assert.equal(await nonLus(ana), 0);
  const l = await conversations(bob);
  assert.equal(l[0].non_lus, 1);
  assert.equal(l[0].dernier, 'Ça va ?');
  assert.deepEqual((await fil(bob, ana)).map((m) => m.corps), ['Salut Bob', 'Salut Ana', 'Ça va ?']);
  assert.equal(await nonLus(bob), 0);
});
