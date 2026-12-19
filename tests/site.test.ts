// Le site public (site/) : toutes les pages se fabriquent, et une page mal remplie arrête la fabrication.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';

// OpenSkool n'a qu'une page, sans fabrication.
const skip = existsSync('site/build.mjs') ? false : 'pas de pages à fabriquer ici';
let lieu = '';
const fabriquer = () => {
  const r = spawnSync(process.execPath, [join(lieu, 'site/build.mjs'), join(lieu, 'sortie')], { encoding: 'utf8' });
  return { code: r.status, dit: r.stdout + r.stderr };
};

before(() => {
  if (skip) return;
  lieu = mkdtempSync(join(tmpdir(), 'site-'));
  cpSync('site', join(lieu, 'site'), { recursive: true });
  cpSync('CHANGELOG.md', join(lieu, 'CHANGELOG.md'));
  symlinkSync(resolve('node_modules'), join(lieu, 'node_modules'));
  mkdirSync(join(lieu, 'sortie'));
});
after(() => { if (lieu) rmSync(lieu, { recursive: true, force: true }); });

test('chaque page est fabriquée, lisible sans JavaScript, et dans le plan du site', { skip }, () => {
  const { code, dit } = fabriquer();
  assert.equal(code, 0, dit);
  const plan = readFileSync(join(lieu, 'sortie/sitemap.xml'), 'utf8');
  for (const genre of ['features', 'compare']) {
    const noms = readdirSync(`site/${genre}`).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
    assert.ok(noms.length > 10);
    for (const nom of noms) {
      const html = readFileSync(join(lieu, 'sortie', genre, `${nom}.html`), 'utf8');
      assert.equal(html.match(/<h1>/g)?.length, 1, nom);
      assert.ok(html.includes(`<link rel="canonical" href="https://openfunnel.org/${genre}/${nom}">`), nom);
      assert.ok(html.includes('class="bref"') && html.includes('class="pied"'), nom);
      assert.ok(html.includes('<link rel="icon" href="/img/icone.svg"'), `${nom} : pas d’icône d’onglet`);
      // Un seul script, celui du badge d'ExtraOrbital : la page se lit sans lui.
      const scripts = html.match(/<script(?! type="application\/ld\+json")[^>]*>/g) ?? [];
      assert.ok(scripts.length === 1 && scripts[0].includes('data-eo-badge'), `${nom} : ${scripts.join(' ')}`);
      assert.ok(plan.includes(`<loc>https://openfunnel.org/${genre}/${nom}</loc>`), nom);
    }
  }
  const accueil = readFileSync(join(lieu, 'sortie/presentation.html'), 'utf8');
  assert.ok(!/<!-- (updates|rivals|footer) -->/.test(accueil));
  assert.ok(accueil.includes('data-eo-badge'), 'pas de badge sur l’accueil');
  const [jour] = /\d{4}-\d\d-\d\d/.exec(readFileSync('CHANGELOG.md', 'utf8').split(/^## /m)[1]) ?? [];
  assert.ok(accueil.includes(`<time datetime="${jour}">`), 'la dernière mise à jour est sur l’accueil');
});

test('une page mal remplie arrête la fabrication, et dit laquelle', { skip }, () => {
  const abimer = (fichier: string, avant: string | RegExp, apres: string, attendu: RegExp) => {
    const ou = join(lieu, fichier), bon = readFileSync(ou, 'utf8'), faux = bon.replace(avant, apres);
    assert.notEqual(faux, bon, `${fichier} : rien n’a été abîmé`);
    writeFileSync(ou, faux);
    const { code, dit } = fabriquer();
    writeFileSync(ou, bon);
    assert.equal(code, 1, `${attendu} aurait dû arrêter la fabrication`);
    assert.match(dit, attendu);
  };
  const p = 'site/compare/skool.md';
  abimer(p, /$/, '\n\nSee [this](/features/nowhere).\n', /lien mort : \/features\/nowhere/);
  abimer(p, /$/, '\n\nSee [this](http://example.com).\n', /lien refusé/);
  abimer(p, /$/, '\n\nOne thing — another.\n', /tiret long/);
  abimer(p, /$/, '\n\n| | OpenFunnel | Skool |\n| --- | --- | --- |\n| Price | Free | |\n', /case vide à la ligne « Price »/);
  abimer(p, /$/, '\n\n<b>Bold</b>\n', /HTML dans le texte/);
  abimer(p, /^title: .*$/m, 'title: Skool', /titre de 5 signes/);
  abimer(p, /^updated: .*$/m, 'updated: yesterday', /date illisible/);
  abimer('site/features/contacts.md', /^image: .*$/m, 'image: nowhere.webp', /image introuvable/);
  abimer('site/index.html', 'href="/features/contacts"', 'href="/features/community"', /aucune carte ne mène à \/features\/contacts/);
  abimer('CHANGELOG.md', /^## 2026-12-18$/m, '## 2026-12-30', /du plus récent au plus ancien/);
  assert.equal(fabriquer().code, 0, 'les pages remises en état se fabriquent');
});
