// Le site public (site/) : toutes les pages se fabriquent dans chaque langue, une page mal remplie arrête la fabrication,
// et une traduction qui ne dit pas la même chose que l'anglais est refusée.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';

// OpenSkool n'a qu'une page, sans fabrication.
const skip = existsSync('site/build.mjs') ? false : 'pas de pages à fabriquer ici';
let lieu = '';
const lancer = (script: string, ...arguments_: string[]) => {
  const r = spawnSync(process.execPath, [join(lieu, 'site', script), ...arguments_], { encoding: 'utf8' });
  return { code: r.status, dit: r.stdout + r.stderr };
};
const fabriquer = () => lancer('build.mjs', join(lieu, 'sortie'));
const sortie = (f: string) => readFileSync(join(lieu, 'sortie', f), 'utf8');
// Un repère du gabarit ou d'une phrase traduite qui n'a pas été remplacé ; les styles et les scripts ont leurs propres accolades.
const REPERE = /<!-- [a-z]+ -->|\{\{|\}\}|<\/?\d+>|\{\w+\}/;
const texte = (html: string) => html.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, '');
// Abîme un fichier le temps d'une commande, qui doit s'arrêter en disant pourquoi.
const abimer = (fichier: string, avant: string | RegExp, apres: string, attendu: RegExp, commande = fabriquer) => {
  const ou = join(lieu, fichier), bon = readFileSync(ou, 'utf8'), faux = bon.replace(avant, apres);
  assert.notEqual(faux, bon, `${fichier} : rien n’a été abîmé`);
  writeFileSync(ou, faux);
  const { code, dit } = commande();
  writeFileSync(ou, bon);
  assert.equal(code, 1, `${attendu} aurait dû l’arrêter`);
  assert.match(dit, attendu);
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
  const plan = sortie('sitemap.xml');
  for (const genre of ['features', 'compare']) {
    const noms = readdirSync(`site/${genre}`).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
    assert.ok(noms.length > 10);
    for (const nom of noms) {
      const html = sortie(`${genre}/${nom}.html`);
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
  const accueil = sortie('presentation.html');
  assert.ok(accueil.includes('data-eo-badge'), 'pas de badge sur l’accueil');
  const [jour] = /\d{4}-\d\d-\d\d/.exec(readFileSync('CHANGELOG.md', 'utf8').split(/^## /m)[1]) ?? [];
  assert.ok(accueil.includes(`<time datetime="${jour}">`), 'la dernière mise à jour est sur l’accueil');
});

test('les écrans du produit sont du HTML, et chaque design proposé a sa feuille', { skip }, () => {
  for (const f of ['presentation.html', 'ar.html']) {
    const html = sortie(f), ecrans = [...html.matchAll(/<div class="vivant" data-ecran="(\w+)"/g)].map((m) => m[1]);
    assert.equal(ecrans.length, 13, f);
    assert.equal(new Set(ecrans).size, 13, f);
    assert.ok(!html.includes('data-pose') && !/<div class="ecran"><img/.test(html), `${f} : un écran n’a pas été posé`);
    const designs = [...html.matchAll(/data-design="([\w-]+)"/g)].map((m) => m[1]);
    assert.equal(designs.length, 18, f);
    // La règle de sécurité du site ne laisse entrer que ces polices, et un écran ne dépend jamais de la largeur de la fenêtre.
    for (const d of designs) assert.ok(!/@import|:root|https?:\/\/(?!www\.w3\.org)|@media[^{]*width/.test(sortie(`designs/${d}.css`)), d);
    for (const [, adresse] of html.matchAll(/data-polices="([^"]+)"/g)) assert.ok(adresse.startsWith('https://fonts.googleapis.com/css2?'), adresse);
  }
});

test('chaque langue a toutes ses pages, dit laquelle elle est, et mène aux autres', { skip }, async () => {
  const { LANGUES } = await import(join(lieu, 'site/langues.mjs')) as { LANGUES: { code: string; tag: string; hreflang: string; dir?: string; features: string; compare: string }[] };
  const plan = [...sortie('sitemap.xml').matchAll(/<loc>https:\/\/openfunnel\.org([^<]*)<\/loc>/g)].map((m) => m[1]);
  const pages = ['features', 'compare'].map((genre) => readdirSync(`site/${genre}`).filter((f) => f.endsWith('.md')).length);
  assert.equal(LANGUES.length, 20);
  assert.equal(plan.length, LANGUES.length * (1 + pages[0] + pages[1]));
  assert.equal(new Set(plan).size, plan.length, 'deux pages à la même adresse');
  for (const L of LANGUES) {
    const racine = L.code === 'en' ? '' : `/${L.code}`;
    assert.equal(plan.filter((x) => x.startsWith(`${racine}/${L.features}/`)).length, pages[0], L.code);
    assert.equal(plan.filter((x) => x.startsWith(`${racine}/${L.compare}/`)).length, pages[1], L.code);
    const une = plan.find((x) => x.startsWith(`${racine}/${L.compare}/`))!;
    for (const [adresse, html] of [[racine || '/', sortie(L.code === 'en' ? 'presentation.html' : `${L.code}.html`)], [une, sortie(`${une.slice(1)}.html`)]]) {
      assert.ok(html.includes(`<html lang="${L.tag}"${L.dir ? ` dir="${L.dir}"` : ''}>`), adresse);
      assert.ok(html.includes(`<link rel="canonical" href="https://openfunnel.org${adresse}">`), adresse);
      // Chaque langue, et l'anglais pour qui n'en a aucune des vingt.
      const soeurs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="https:\/\/openfunnel\.org([^"]*)">/g)];
      assert.deepEqual(soeurs.map((m) => m[1]), [...LANGUES.map((X) => X.hreflang), 'x-default'], adresse);
      for (const [, , vers] of soeurs) assert.ok(plan.includes(vers), `${adresse} mène à ${vers}, qui n’existe pas`);
      assert.equal(html.match(/ aria-current="true">[^<]+<\/a><\/li>/g)?.length, 2, `${adresse} : sa langue ressort dans les deux listes`);
      assert.equal(REPERE.exec(texte(html))?.[0], undefined, `${adresse} : un repère est resté`);
    }
  }
});

test('la page de lancement parle la langue du visiteur, et ne porte que son propre script', { skip }, async () => {
  const { LANGUES } = await import(join(lieu, 'site/langues.mjs')) as { LANGUES: { code: string; tag: string }[] };
  const plan = sortie('sitemap.xml'), serveur = ['lancement.ts', 'route.ts'].map((f) => readFileSync(`site/launch/${f}`, 'utf8')).join('\n');
  // Un texte que le serveur rend sans passer par dit() resterait en anglais partout.
  assert.deepEqual(serveur.match(/(?:texte: |message: |non\()['"`][^\n]*/g) ?? [], []);
  for (const L of LANGUES) {
    const en = L.code === 'en', adresse = en ? '/launch' : `/${L.code}/launch`, html = sortie(`${adresse.slice(1)}.html`);
    assert.ok(html.includes(`<html lang="${L.tag}"`) && html.includes(`<link rel="canonical" href="https://openfunnel.org${adresse}">`), adresse);
    assert.ok(html.includes('<meta name="robots" content="noindex">') && !plan.includes(`${adresse}<`), `${adresse} : cette page ne se cherche pas`);
    assert.deepEqual(html.match(/<script(?! type="application\/json")[^>]*>/g), ['<script src="/launch.js">'], adresse);
    assert.equal(html.match(/name="lang" value="([a-z]+)"/g)?.length ?? 0, en ? 0 : 3, `${adresse} : chaque formulaire dit sa langue`);
    assert.equal(REPERE.exec(texte(html))?.[0], undefined, `${adresse} : un repère est resté`);
    const dits = Object.entries(JSON.parse(/id="dits">([\s\S]*?)<\/script>/.exec(html)![1])) as [string, string][];
    assert.ok(en ? !dits.length : dits.length > 25, adresse);
    for (const [anglais, traduit] of dits) assert.ok(traduit && traduit !== anglais, `${adresse} : resté en anglais, ${anglais}`);
    assert.ok(sortie(en ? 'presentation.html' : `${L.code}.html`).includes(`data-eo href="${adresse}"`), `l’accueil ${L.code} mène à ${adresse}`);
  }
  const autre = sortie('launch-openskool.html');
  assert.ok(autre.includes('name="app" value="openskool"') && !/OpenFunnel|value="openfunnel"/.test(texte(autre)), 'la page d’OpenSkool ne parle que de lui');
});

test('rien ne ramène à l’anglais, et aucun mot n’est coupé au milieu d’une syllabe', { skip }, () => {
  // Le journal écrit ses liens en entier, pour GitHub : sur le site, ils mènent à la page dans la langue du visiteur.
  assert.ok(readFileSync('CHANGELOG.md', 'utf8').includes('(https://openfunnel.org/launch)'));
  const jours = (f: string) => /<div class="journal">[\s\S]*?<\/div><\/section>\s*<\/div>/.exec(sortie(f))![0];
  assert.ok(jours('fr.html').includes('href="/fr/launch"') && jours('presentation.html').includes('href="/launch"'));
  abimer('CHANGELOG.md', '(https://openfunnel.org/launch)', '(https://openfunnel.org/nowhere)', /lien mort : \/nowhere/);
  abimer('site/index.html', '<a href="/compare/systeme-io">', '<a href="https://openfunnel.org/compare/systeme-io">', /elle ne suit pas la langue/);
  // Une question de l'accueil ouvre la page de lancement sur son onglet de mise à jour, et sur aucun autre.
  assert.ok(sortie('fr.html').includes('href="/fr/launch#update"') && sortie('presentation.html').includes('href="/launch#update"'));
  abimer('site/index.html', 'href="/launch#update"', 'href="/launch#features"', /onglet inconnu : \/launch#features/);
  // En hindi, une voyelle est un signe posé sur sa lettre : le mot composé reste d'un bloc, entier.
  const ou = join(lieu, 'site/i18n/hi/strings.json'), bon = readFileSync(ou, 'utf8');
  writeFileSync(ou, bon.replace(/"Online in about a minute\.": "[^"]+"/, '"Online in about a minute.": "वन-क्लिक"'));
  const { code, dit } = fabriquer();
  writeFileSync(ou, bon);
  assert.equal(code, 0, dit);
  assert.ok(sortie('hi.html').includes('<span class="un">वन-क्लिक</span>'));
  assert.equal(fabriquer().code, 0);
});

test('une traduction qui change un chiffre, un lien, une ligne ou un libellé est refusée', { skip }, () => {
  const fr = () => lancer('traductions.mjs', 'fr'), p = 'site/i18n/fr/compare/skool.md';
  assert.equal(fr().code, 0, fr().dit);
  abimer(p, /\$ par mois/, '$ les 45 jours', /nombre\(s\) ajouté\(s\) : 45/, fr);
  abimer(p, '(/features/', '(/compare/kajabi/', /pas les mêmes liens/, fr);
  abimer(p, /^\| [^|\n]+ \| Oui \| .*\n/m, '', /tableau de \d+ × 3 .* en anglais/, fr);
  abimer(p, /\*\*([^*]+)\*\*/, '$1', /passage\(s\) en gras/, fr);
  abimer('site/i18n/fr/strings.json', /"Launch with EO": "[^"]+"/, '"Launch with EO": "Lancez-vous avec EO"', /17 au plus/, fr);
  // L'anglais change : la page traduite reste en ligne, et revient dans ce qui reste à faire.
  const ou = join(lieu, 'site/compare/skool.md'), bon = readFileSync(ou, 'utf8');
  writeFileSync(ou, `${bon}\nOne more sentence.\n`);
  const { code, dit } = fr();
  writeFileSync(ou, bon);
  assert.equal(code, 0, dit);
  assert.match(dit, /compare\/skool\.md \(l’anglais a changé depuis/);
});

test('une page mal remplie arrête la fabrication, et dit laquelle', { skip }, () => {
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
