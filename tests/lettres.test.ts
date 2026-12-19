// Un nom devient une adresse : dans quelque alphabet européen qu'il soit écrit, aucune de ses lettres ne se perd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { slugifier } from '../src/lib/format';
import { LETTRES } from '../src/lib/lettres';

test('une adresse garde chaque lettre du nom, accentuée, barrée ou cyrillique', () => {
  for (const [nom, adresse] of [
    ['Été à Nîmes', 'ete-a-nimes'], ['Łódź żółć', 'lodz-zolc'], ['Đào tạo bán hàng', 'dao-tao-ban-hang'], ['Işık Öğretim', 'isik-ogretim'],
    ['Straße', 'strasse'], ['Cœur & Æsir', 'coeur-aesir'], ['Søren', 'soren'], ['Моя школа', 'moya-shkola'], ['Відео-уроки її', 'video-uroki-yiyi'], ['Ёлка, съезд', 'yolka-sezd'],
  ]) assert.equal(slugifier(nom), adresse, nom);
  assert.equal(slugifier('我的课程'), 'untitled', 'une écriture qui ne se transcrit pas lettre à lettre');
});

// launch.js est servi tel quel : il ne peut pas importer la liste, il la recopie.
const PAGE = 'site/launch/launch.js';
test('la page de lancement montre le nom que le serveur gardera', { skip: existsSync(PAGE) ? false : 'pas de page de lancement ici' }, () => {
  assert.ok(readFileSync(PAGE, 'utf8').includes(`'${LETTRES}'`));
});
