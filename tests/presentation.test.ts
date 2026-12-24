// La page de vente publique : ce qu'un visiteur sans compte peut voir, et ce qui reste réservé aux membres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { ecrire } from '../src/lib/marque';
import { lireChampImages } from '../src/lib/images';
import { createur, imagePublique } from '../src/lib/presentation';

const WEBP = `data:image/webp;base64,${Buffer.from('RIFF0000WEBPVP8 ').toString('base64')}`;
const champ = (v: unknown) => { const f = new FormData(); f.set('images', typeof v === 'string' ? v : JSON.stringify(v)); return f; };

test('images : les nouvelles sont gardées, les anciennes conservées dans l\'ordre, le reste refusé', async () => {
  const r = await lireChampImages(champ([WEBP, 'https://cdn.example.com/a.png']), 'images', 6);
  assert.ok('urls' in r);
  assert.match(r.urls[0], /^\/api\/image\/[0-9a-f-]{36}$/);
  assert.equal(r.urls[1], 'https://cdn.example.com/a.png');
  for (const v of ['pas du json', { a: 1 }, [3], ['javascript:alert(1)'], ['data:image/svg+xml;base64,AAAA'], [`data:image/png;base64,${Buffer.from('<script>').toString('base64')}`], Array(7).fill('https://cdn.example.com/a.png')]) {
    assert.ok('erreur' in await lireChampImages(champ(v), 'images', 6), JSON.stringify(v));
  }
  assert.deepEqual(await lireChampImages(new FormData(), 'images', 6), { urls: [] });
});

test('une image n\'est publique que si la page de vente en ligne la montre, ou une offre', async () => {
  const r = await lireChampImages(champ([WEBP, WEBP]), 'images', 6);
  assert.ok('urls' in r);
  const [montree, autre] = r.urls.map((u) => u.split('/').pop()!);
  await ecrire('vente', { active: false, images: [r.urls[0]] });
  assert.equal(await imagePublique(montree), false);
  await ecrire('vente', { active: true, images: [r.urls[0]] });
  assert.equal(await imagePublique(montree), true);
  assert.equal(await imagePublique(autre), false);
  // Un bon de commande montre l'image d'une offre à des acheteurs sans compte.
  await q(`insert into offers (name, image_url) values ('Print', $1)`, [r.urls[1]]);
  assert.equal(await imagePublique(autre), true);
  await q(`update offers set archived_at = now()`);
  assert.equal(await imagePublique(autre), false);
});

test('le créateur affiché est un administrateur qui a un nom', async () => {
  await q(`insert into users (email, name, unsubscribe_token) values ('membre-pres@example.com', 'Membre', 'x-pres-1')`);
  assert.equal(await createur(), null);
  await q(`insert into users (email, name, is_admin, unsubscribe_token) values ('chef-pres@example.com', 'Alex Morgan', true, 'x-pres-2')`);
  assert.equal((await createur())?.nom, 'Alex Morgan');
});
