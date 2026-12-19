// La page de lancement (site/launch/) face à un faux ExtraOrbital : l'autorisation, le lancement, la reprise, la mise à jour.
// Les réponses du faux sont celles relevées chez le vrai le 19/12/2026.
import { afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

// OpenSkool n'a pas cette page : son bouton mène à celle d'openfunnel.org.
const LA: string = '../site/launch/lancement';
const skip = existsSync('site/launch/lancement.ts') ? false : 'pas de page de lancement ici';
let L: any;
before(async () => { if (!skip) L = await import(LA); });
const SITE = 'https://openfunnel.org', vrai = globalThis.fetch;
afterEach(() => { globalThis.fetch = vrai; });

type Args = Record<string, any>;
type Faux = Record<string, (a: Args) => unknown>;
const refus = (texte: string) => ({ refus: true, texte, donnees: null });
const rendu = (x: unknown) => (x && typeof x === 'object' && 'refus' in x ? x : { refus: false, texte: typeof x === 'string' ? x : JSON.stringify(x), donnees: typeof x === 'string' ? null : x });
function faux(f: Faux) {
  const appels: [string, Args][] = [];
  const o = async (nom: string, args: Args = {}) => { appels.push([nom, args]); if (!f[nom]) throw new Error(`outil inattendu : ${nom}`); return rendu(await f[nom](args)); };
  return { o, appels, noms: () => appels.map(([n]) => n) };
}
const normal: Faux = {
  create_project: (a) => ({ project: { projectId: a.name }, preview: {} }),
  whoami: () => ({ user: { email: 'owner@example.com' } }),
  Bash: () => 'versé\n[exit 0]',
  env_set: () => ({ keys: ['SETUP_TOKEN'], restarted: true }),
  deploy: (a) => ({ version: 1, status: 'building', url: `https://${a.project}.extraorbital-apps.com` }),
  deployment_status: (a) => ({ version: a.version, status: 'ready', url: `https://${a.project}.extraorbital-apps.com` }),
};
const neuf = (x: Args = {}) => ({ app: 'openfunnel', quoi: 'neuf', etape: 'projet', debut: Date.now(), projet: 'my-academy', acces: 'SECRET', fin: Date.now() + 3_600_000, ...x });
async function jusquauBout(l: any, o: unknown, repond = async () => true, max = 12) { while (max-- && l.etape !== 'pret' && !l.erreur && !l.choix) l = await L.avancer(l, o, repond); return l; }

test('un nom tapé devient un nom de projet, ou rien', { skip }, () => {
  for (const [tape, attendu] of [['My Academy', 'my-academy'], ['  Été à Paris ! ', 'ete-a-paris'], ['shop-2', 'shop-2'], ['ab', null], ['', null], [null, null], ['---', null], ['日本', null], ['x'.repeat(90), 'x'.repeat(40)], ['a; rm -rf /', 'a-rm-rf'], ['Đào tạo', 'dao-tao'], ['Łódź', 'lodz'], ['Моя школа', 'moya-shkola']] as const) {
    assert.equal(L.nomDeProjet(tape), attendu, String(tape));
  }
});

test('l’autorisation : PKCE, retour vérifié, accès d’une heure au plus', { skip }, async () => {
  const { l, adresse } = L.demander(SITE, 'openskool', 'neuf', 'my-academy'), p = new URL(adresse).searchParams;
  assert.ok(adresse.startsWith('https://extraorbital.dev/api/auth/oauth2/authorize?'));
  assert.equal(p.get('client_id'), 'https://openfunnel.org/launch/openskool.json');
  assert.equal(p.get('code_challenge'), createHash('sha256').update(l.verifieur).digest('base64url'));
  assert.ok(!adresse.includes(l.verifieur));
  assert.equal(L.client(SITE, 'openskool').client_id, p.get('client_id'), 'le client se décrit à sa propre adresse');
  assert.ok(L.client(SITE, 'openskool').redirect_uris.includes(p.get('redirect_uri')));
  for (const app of Object.keys(L.APPS)) {
    const c = L.client(SITE, app);
    for (const u of [c.client_id, c.client_uri, c.logo_uri, ...c.redirect_uris]) assert.equal(new URL(u).origin, SITE, `${app} : ExtraOrbital refuse une fiche qui cite un autre site (${u})`);
  }

  const envois: URLSearchParams[] = [];
  globalThis.fetch = (async (_: unknown, i: RequestInit) => { envois.push(i.body as URLSearchParams); return Response.json({ access_token: 'SECRET', expires_in: 999_999 }); }) as typeof fetch;
  const retour = (x: Args) => new URLSearchParams({ code: 'abc', state: l.etat, iss: 'https://extraorbital.dev/api/auth', ...x });
  for (const [cas, q] of Object.entries({ 'autre état': retour({ state: 'x' }), 'sans état': new URLSearchParams({ code: 'abc' }), refusé: retour({ error: 'access_denied' }), 'autre émetteur': retour({ iss: 'https://evil.example' }), 'sans code': new URLSearchParams({ state: l.etat }) })) {
    const s = await L.accorder(SITE, l, q);
    assert.ok(s.erreur && !s.acces, cas); assert.equal(s.etape, 'accord', cas);
  }
  assert.equal(envois.length, 0, 'rien n’est échangé tant que le retour n’est pas bon');
  const bon = await L.accorder(SITE, l, retour({}));
  assert.equal(bon.etape, 'projet'); assert.equal(bon.acces, 'SECRET'); assert.ok(bon.fin - Date.now() <= 3_600_000);
  assert.equal(envois[0].get('code_verifier'), l.verifieur);
  assert.ok((await L.accorder(SITE, bon, retour({}))).erreur, 'un retour ne sert qu’une fois');
});

test('un lancement entier : le code est posé avant la mise en ligne, et l’accès disparaît à la fin', { skip }, async () => {
  const f = faux(normal), fin = await jusquauBout(neuf(), f.o);
  assert.equal(fin.etape, 'pret');
  assert.deepEqual(f.noms(), ['create_project', 'whoami', 'Bash', 'env_set', 'deploy', 'deployment_status']);
  const pose = f.appels.find(([n]) => n === 'env_set')![1].set.SETUP_TOKEN;
  assert.match(pose, /^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
  assert.deepEqual(L.vue(fin), { app: 'openfunnel', quoi: 'neuf', etape: 'pret', projet: 'my-academy', erreur: undefined, choix: undefined, adresse: 'https://my-academy.extraorbital-apps.com', code: pose, email: 'owner@example.com' });
  assert.ok(!JSON.stringify(fin).includes('SECRET'), 'l’accès n’est pas gardé');
});

test('le lancement garde la langue de sa page, jusqu’au retour d’ExtraOrbital', { skip }, async () => {
  const { l } = L.demander(SITE, 'openfunnel', 'neuf', 'my-academy', 'fr');
  assert.equal(L.pageDe(l), '/fr/launch');
  assert.equal(L.pageDe(await L.accorder(SITE, l, new URLSearchParams({ error: 'access_denied', state: l.etat }))), '/fr/launch');
  assert.equal(L.pageDe({ app: 'openfunnel' }), '/launch');
  assert.equal(L.pageDe({ app: 'openskool', langue: 'fr' }), '/launch/openskool', 'cette page n’existe qu’en anglais');
  for (const v of ['', 'FR', '//', 'fr/..', 'fra', null, undefined]) assert.equal(L.estLangue(v), false, String(v));
  // Un mot à placer voyage à part : la phrase reste celle que la page sait traduire.
  const pris = await jusquauBout(neuf(), faux({ ...normal, create_project: () => refus('Error: my-academy already exists'), get_project: () => ({ projectId: 'my-academy', production: { url: 'x' }, previews: [] }) }).o);
  assert.deepEqual(pris.erreur, { texte: 'You already have a project called {name}. Pick another name.', mot: 'my-academy', genre: 'nom' });
});

test('la page ne reçoit jamais l’accès, ni le code avant la fin', { skip }, async () => {
  let l: any = neuf(); const { o } = faux(normal);
  while (l.etape !== 'pret') { const v = JSON.stringify(L.vue(l)); assert.ok(!v.includes('SECRET') && !/"(code|acces|verifieur|etat)":/.test(v), v); l = await L.avancer(l, o, async () => true); }
  assert.deepEqual(L.vue(L.demander(SITE, 'openfunnel', 'neuf', 'x-y-z').l), { etape: null });
  assert.deepEqual(L.vue(null), { etape: null });
});

test('un nom déjà pris en demande un autre ; un projet né de ce lancement même se reprend', { skip }, async () => {
  const pris = (createdAt: string, production: unknown) => faux({ ...normal, create_project: () => refus('Error: Project my-academy already exists in default'), get_project: () => ({ projectId: 'my-academy', production, previews: [{ branch: 'default', createdAt }] }) });
  const tard = new Date(Date.now() + 5000).toISOString(), hier = new Date(Date.now() - 86_400_000).toISOString();
  for (const f of [pris(hier, null), pris(tard, { version: 1 }), pris('', null)]) {
    const l = await jusquauBout(neuf(), f.o);
    assert.equal(l.erreur.genre, 'nom'); assert.ok(!f.noms().includes('Bash'), 'rien n’est versé dans le projet d’un autre travail');
  }
  assert.equal((await jusquauBout(neuf(), pris(tard, null).o)).etape, 'pret');
});

test('un refus d’ExtraOrbital se lit avec ses mots, et son lien seulement s’il mène chez lui', { skip }, async () => {
  const l = await jusquauBout(neuf(), faux({ ...normal, create_project: () => refus('Error: Add a card to create another database: https://extraorbital.dev/link/fl_8a2c (see https://evil.example/x)') }).o);
  assert.equal(l.erreur.lien, 'https://extraorbital.dev/link/fl_8a2c'); assert.ok(!l.erreur.texte.includes('https:')); assert.equal(l.etape, 'projet', 'on peut réessayer');
  assert.equal((await jusquauBout(neuf(), faux({ ...normal, create_project: () => refus('Error: no. https://evil.example/x') }).o)).erreur.lien, undefined);
});

test('une construction ratée relance une mise en ligne ; une construction lente attend', { skip }, async () => {
  let n = 0;
  const f = faux({ ...normal, deployment_status: (a) => ({ version: a.version, status: ['building', 'building', 'failed', 'ready'][n++], url: 'https://my-academy.extraorbital-apps.com' }) });
  let l = await jusquauBout(neuf(), f.o);
  assert.match(l.erreur.texte, /build failed/); assert.equal(l.etape, 'envoi');
  const { erreur: _, ...suite } = l; l = await jusquauBout(suite, f.o);
  assert.equal(l.etape, 'pret'); assert.equal(f.noms().filter((x) => x === 'deploy').length, 2);
});

test('une mise à jour ne touche qu’un site lancé d’ici, garde son code, et refait un aperçu effacé', { skip }, async () => {
  const projets = (...noms: string[]) => ({ list_projects: () => noms.map((projectId) => ({ projectId, production: { version: 1 } })), list_deployments: (a: Args) => [{ version: 1, message: a.project.startsWith('mine') ? `${a.project.endsWith('school') ? 'OpenSkool' : 'OpenFunnel'}, from openfunnel.org/launch` : 'OpenFunnel' }] });
  const maj = (x: Args = {}) => neuf({ quoi: 'maj', projet: undefined, ...x });
  assert.equal((await jusquauBout(maj(), faux({ ...normal, ...projets('shop', 'blog') }).o)).erreur.genre, 'accord', 'aucun site à mettre à jour');

  let vu = 0;
  const un = faux({ ...normal, ...projets('shop', 'mine-school'), Bash: () => (vu++ ? 'versé\n[exit 0]' : refus('Error: mine-school has no preview: start a preview from the template')), create_preview: () => ({ preview: {} }) });
  const l = await jusquauBout(maj(), un.o);
  assert.equal(l.etape, 'pret'); assert.equal(l.projet, 'mine-school'); assert.equal(l.app, 'openskool');
  assert.ok(!un.noms().includes('env_set') && !un.noms().includes('create_project')); assert.equal(L.vue(l).code, undefined);
  assert.match(un.appels.filter(([n]) => n === 'Bash').at(-1)![1].command, /cashflowwiz\/OpenSkool/);

  const deux = faux({ ...normal, ...projets('mine-a', 'mine-b', 'shop') }), choix = await jusquauBout(maj(), deux.o);
  assert.deepEqual(choix.choix, ['mine-a', 'mine-b']);
  assert.equal((await jusquauBout(maj({ projet: 'mine-b' }), deux.o)).projet, 'mine-b');
  assert.deepEqual((await jusquauBout(maj({ projet: 'shop' }), deux.o)).choix, ['mine-a', 'mine-b'], 'un autre projet du compte ne se met pas à jour d’ici');
});

test('un accès refusé par ExtraOrbital arrête tout ; ses réponses se lisent dans leurs deux formes', { skip }, async () => {
  const rpc = { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"a":1}' }] } };
  for (const r of [() => Response.json(rpc), () => new Response(`event: message\ndata: ${JSON.stringify(rpc)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })]) {
    globalThis.fetch = (async () => r()) as typeof fetch;
    assert.deepEqual((await L.outils('SECRET')('whoami')).donnees, { a: 1 });
  }
  globalThis.fetch = (async () => new Response('', { status: 401 })) as typeof fetch;
  await assert.rejects(L.outils('SECRET')('whoami'), L.AccesPerdu);
});
