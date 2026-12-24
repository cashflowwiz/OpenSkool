// Les essais des points sensibles : webhook, accès, texte des leçons, vidéos, redirections, chiffres.
// Base Postgres en mémoire (PGLITE_DIR=:memory:), aucune donnée réelle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { appliquerCommande } from '../src/lib/paiements/commandes';
import { signerWhop, verifierWhop } from '../src/lib/paiements/whop';
import { signerStripe, verifierStripe } from '../src/lib/paiements/stripe';
import { markdownVersHtml, parties } from '../src/lib/markdown';
import { lireVideo } from '../src/lib/video';
import { cheminSur, normaliserEmail, urlSure } from '../src/lib/securite';
import { chiffres } from '../src/lib/metriques';
import { creerJetonConnexion, creerUtilisateur, essayerCode } from '../src/lib/comptes';
import { commande } from './fabrique';

const JOUR = 86400e3;

async function produit(slug: string, ref: string) {
  const [p] = await q<{ id: string }>(`insert into products (slug, title, payment_ref, published) values ($1,$1,$2,true) returning id`, [slug, ref]);
  return p.id;
}
const acces = async (email: string) => (await q<{ slug: string }>(
  `select distinct p.slug from products p join order_items i on i.product_uuid = p.payment_ref and i.is_fulfillable
   join orders o on o.uuid = i.order_uuid join users u on u.id = o.user_id where u.email = $1`, [email])).map((r) => r.slug);

test('signature Whop (Standard Webhooks) : seule la bonne clé, dans les cinq minutes', () => {
  const corps = '{"type":"payment.succeeded","data":{"id":"pay_x"}}';
  const ts = String(Math.floor(Date.now() / 1000));
  const h = (sig: string, t = ts) => new Headers({ 'webhook-id': 'msg_1', 'webhook-timestamp': t, 'webhook-signature': `v1,${sig}` });
  const bonne = signerWhop('ws_secret_essai_123', 'msg_1', ts, corps);
  assert.equal(verifierWhop(corps, h(bonne), 'ws_secret_essai_123'), null);
  assert.notEqual(verifierWhop(corps, h(bonne), 'ws_autre_secret_456'), null);
  assert.notEqual(verifierWhop(corps + ' ', h(bonne), 'ws_secret_essai_123'), null);
  assert.notEqual(verifierWhop(corps, h(bonne, String(Number(ts) - 3600)), 'ws_secret_essai_123'), null);
  assert.notEqual(verifierWhop(corps, new Headers(), 'ws_secret_essai_123'), null);
});

test('signature Stripe : seule la bonne clé, dans les cinq minutes', () => {
  const corps = '{"id":"evt_1","type":"invoice.paid"}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = signerStripe('whsec_essai', ts, corps);
  assert.equal(verifierStripe(corps, `t=${ts},v1=${sig}`, 'whsec_essai'), null);
  assert.equal(verifierStripe(corps, `t=${ts},v1=${'0'.repeat(64)},v1=${sig}`, 'whsec_essai'), null, 'plusieurs signatures, dont la bonne');
  assert.notEqual(verifierStripe(corps, `t=${ts},v1=${sig}`, 'whsec_autre'), null);
  assert.notEqual(verifierStripe(corps + ' ', `t=${ts},v1=${sig}`, 'whsec_essai'), null);
  const vieux = String(Number(ts) - 3600);
  assert.notEqual(verifierStripe(corps, `t=${vieux},v1=${signerStripe('whsec_essai', vieux, corps)}`, 'whsec_essai'), null);
  assert.notEqual(verifierStripe(corps, null, 'whsec_essai'), null);
  assert.notEqual(verifierStripe(corps, 'n_importe_quoi', 'whsec_essai'), null);
});

test('paiement, résiliation, expiration : l\'accès suit is_fulfillable', async () => {
  await produit('academie', 'prod_t_1');
  const debut = new Date(Date.now() - 40 * JOUR);
  const o = commande({ email: 'Jean@Example.com', prenom: 'Jean', produit: 'prod_t_1', debut, paiements: 2 });
  const a = await appliquerCommande(o, true);
  assert.equal(a.gardee, true);
  assert.deepEqual(a.nouveauxProduits.map((p) => p.slug), ['academie']);
  assert.deepEqual(await acces('jean@example.com'), ['academie'], 'adresse ramenée en minuscules');

  // Même commande rejouée : aucun « nouvel accès », donc pas de second e-mail de bienvenue.
  assert.equal((await appliquerCommande(o, true)).nouveauxProduits.length, 0);

  // Résiliée en fin de période : l'accès reste.
  await appliquerCommande({ ...o, subscription_status: 'canceling' as const, updated_at: new Date().toISOString() }, true);
  assert.deepEqual(await acces('jean@example.com'), ['academie']);

  // Expirée : l'accès tombe et la date de fin est notée.
  const fin = { ...o, subscription_status: 'expired' as const, items: o.items.map((i) => ({ ...i, is_fulfillable: false })), updated_at: new Date().toISOString() };
  await appliquerCommande(fin, true);
  assert.deepEqual(await acces('jean@example.com'), []);
  const [r] = await q<{ ended_at: Date | null }>(`select ended_at from orders where uuid = $1`, [o.uuid]);
  assert.ok(r.ended_at);
});

test('un vieil état arrivé en retard n\'écrase pas un état plus récent (sans relecture)', async () => {
  await produit('retard', 'prod_t_2');
  const o = commande({ email: 'ordre@example.com', produit: 'prod_t_2', debut: new Date(Date.now() - 5 * JOUR) });
  const recent = { ...o, subscription_status: 'expired' as const, items: o.items.map((i) => ({ ...i, is_fulfillable: false })), updated_at: new Date().toISOString() };
  await appliquerCommande(recent, false);
  const ancien = { ...o, updated_at: new Date(Date.now() - 3600e3).toISOString() };
  const a = await appliquerCommande(ancien, false);
  assert.equal(a.gardee, false);
  assert.deepEqual(await acces('ordre@example.com'), []);
});

test('les commandes d\'autres produits ne sont pas gardées', async () => {
  const o = commande({ email: 'autre@example.com', produit: 'prod_inconnu', debut: new Date() });
  const a = await appliquerCommande(o, true);
  assert.equal(a.gardee, false);
  assert.equal((await q(`select 1 from users where email = 'autre@example.com'`)).length, 0);
});

test('accès offert : ouvert, mais jamais compté comme revenu', async () => {
  await produit('offert', 'prod_t_3');
  const avant = await chiffres();
  await appliquerCommande(commande({ email: 'ami@example.com', produit: 'prod_t_3', offert: true, debut: new Date() }), true);
  assert.deepEqual(await acces('ami@example.com'), ['offert']);
  const apres = await chiffres();
  assert.equal(apres.revenuTotal, avant.revenuTotal);
  assert.equal(apres.mrr, avant.mrr);
});

test('MRR des seuls mensuels, ARR = annuels + MRR × 12, résiliés comptés à part, essais exclus', async () => {
  await produit('mrr', 'prod_t_4');
  const base = await chiffres();
  await appliquerCommande(commande({ email: 'm1@example.com', produit: 'prod_t_4', montant: 50, debut: new Date(Date.now() - 10 * JOUR) }), true);
  await appliquerCommande(commande({ email: 'm2@example.com', produit: 'prod_t_4', interval: 'year', montant: 600, debut: new Date(Date.now() - 10 * JOUR) }), true);
  await appliquerCommande(commande({ email: 'm3@example.com', produit: 'prod_t_4', montant: 30, statut: 'canceling', debut: new Date(Date.now() - 10 * JOUR) }), true);
  const essai = commande({ email: 'm4@example.com', produit: 'prod_t_4', montant: 99, debut: new Date() });
  await appliquerCommande({ ...essai, payments: [] }, true);
  const c = await chiffres();
  assert.equal(+(c.mrr - base.mrr).toFixed(2), 50 + 30);
  assert.equal(+(c.arr - base.arr).toFixed(2), 600 + (50 + 30) * 12);
  assert.equal(+(c.arrPartant - base.arrPartant).toFixed(2), 30 * 12);
  assert.equal(c.abonnesActifs - base.abonnesActifs, 3);
});

test('texte des leçons : aucun script ne passe', () => {
  const pieges = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[clic](javascript:alert(1))',
    '[clic](JaVaScRiPt:alert(1))',
    '![x](javascript:alert(1))',
    '<a href="javascript:alert(1)">x</a>',
    '[x](data:text/html;base64,PHNjcmlwdD4=)',
    '<iframe src="https://evil.example"></iframe>',
    '<svg onload=alert(1)>',
  ];
  for (const p of pieges) {
    const html = markdownVersHtml(p);
    assert.doesNotMatch(html, /<script|<img[^>]+onerror|<svg|<iframe|href="javascript:|src="javascript:|href="data:/i, `${p} -> ${html}`);
  }
  assert.match(markdownVersHtml('[site](https://exemple.fr)'), /href="https:\/\/exemple\.fr\/" target="_blank" rel="noopener noreferrer nofollow"/);
  assert.match(markdownVersHtml('## Titre\n\n**gras**'), /<h2>Titre<\/h2>[\s\S]*<strong>gras<\/strong>/);
});

test('vidéos : seuls les hébergeurs reconnus donnent un lecteur', () => {
  assert.equal(lireVideo('https://vimeo.com/123456789')?.embed.startsWith('https://player.vimeo.com/video/123456789?'), true);
  assert.match(lireVideo('https://vimeo.com/123456789/abcdef1234')!.embed, /h=abcdef1234/);
  assert.match(lireVideo('https://player.vimeo.com/video/123456789?h=ff00ff')!.embed, /h=ff00ff/);
  assert.match(lireVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')!.embed, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.equal(lireVideo('https://evil.example/video/123456789'), null);
  assert.equal(lireVideo('javascript:alert(1)'), null);
  assert.equal(lireVideo('http://vimeo.com/123456789'), null);
  assert.equal(lireVideo('https://acme.wistia.com/medias/abc123def4')?.embed, 'https://fast.wistia.net/embed/iframe/abc123def4?videoFoam=true');
  assert.equal(lireVideo('https://fast.wistia.net/embed/iframe/abc123def4')?.fournisseur, 'wistia');
  assert.match(lireVideo('https://www.loom.com/share/0123456789abcdef0123456789abcdef')!.embed, /^https:\/\/www\.loom\.com\/embed\/0123456789abcdef0123456789abcdef\?/);
  assert.equal(lireVideo('https://iframe.mediadelivery.net/play/12345/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0')?.embed.startsWith('https://iframe.mediadelivery.net/embed/12345/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0'), true);
  assert.equal(lireVideo('https://www.dailymotion.com/video/x8abcde')?.embed, 'https://www.dailymotion.com/embed/video/x8abcde');
  assert.equal(lireVideo('https://dai.ly/x8abcde')?.fournisseur, 'dailymotion');
  assert.equal(lireVideo('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing')?.embed, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/preview');
  assert.equal(lireVideo('https://customer-abc123xyz.cloudflarestream.com/0123456789abcdef0123456789abcdef/watch')?.embed, 'https://customer-abc123xyz.cloudflarestream.com/0123456789abcdef0123456789abcdef/iframe');
  assert.equal(lireVideo('https://stream.mux.com/AbCdEf0123456789.m3u8')?.embed, 'https://player.mux.com/AbCdEf0123456789');
  assert.equal(lireVideo('https://cdn.example.com/cours/lecon-1.mp4')?.fournisseur, 'fichier');
  assert.equal(lireVideo('https://evil.wistia.com.example/medias/abc123def4'), null);
  assert.equal(lireVideo('https://www.loom.com/share/pas-un-identifiant'), null);
  assert.equal(lireVideo('https://evil.example/cloudflarestream.com/0123456789abcdef0123456789abcdef'), null);
});

test('redirection après connexion : jamais vers un autre site', () => {
  assert.equal(cheminSur('/p/academie'), '/p/academie');
  for (const v of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/a\nb', null, 42]) {
    assert.equal(cheminSur(v, '/accueil'), '/accueil', String(v));
  }
});

// Le nombre de requêtes d'une action, sans le ménage que `limiter` fait de temps en temps.
async function requetes(action: () => Promise<unknown>): Promise<number> {
  const base = await (globalThis as unknown as { __db: Promise<{ query: (texte: string, params?: unknown[]) => Promise<unknown[]> }> }).__db;
  const vraie = base.query; let n = 0;
  base.query = (texte, params) => { if (!texte.startsWith('delete from rate_limits')) n++; return vraie(texte, params); };
  try { await action(); } finally { base.query = vraie; }
  return n;
}

test('un code de connexion ne sert qu\'une fois, et ses refus ne disent jamais qu\'une adresse est cliente', async () => {
  const { id } = await creerUtilisateur('cliente@example.com', null);
  const autre = (c: string) => (c === '000000' ? '111111' : '000000');
  const essais = async () => (await q<{ attempts: number }>(`select attempts from login_tokens where user_id = $1 order by created_at desc limit 1`, [id]))[0].attempts;
  const un = await creerJetonConnexion(id);
  // Une inconnue et une cliente reçoivent la même réponse, du premier au dernier essai, et après.
  const inconnue: number[] = [], cliente: number[] = [];
  for (let i = 0; i < 5; i++) {
    inconnue.push(await requetes(async () => assert.equal(await essayerCode('inconnue@example.com', '123456'), null)));
    cliente.push(await requetes(async () => assert.equal(await essayerCode('cliente@example.com', autre(un.code)), null)));
  }
  assert.deepEqual(cliente, inconnue, 'autant de requêtes à la base : le temps de réponse ne dit rien non plus');
  assert.equal(await essayerCode('cliente@example.com', un.code), null, 'cinq erreurs, et le bon code ne vaut plus rien');
  assert.equal(await essais(), 5, 'un essai refusé ne se compte plus');
  const deux = await creerJetonConnexion(id);
  assert.equal(await essayerCode('cliente@example.com', deux.code), id);
  assert.equal(await essayerCode('cliente@example.com', deux.code), null, 'déjà servi');
  // Dix essais par jour, tous codes confondus : le onzième refuse même un code juste, et le lien de l'e-mail reste bon.
  for (let i = 0; i < 2; i++) assert.equal(await essayerCode('cliente@example.com', autre((await creerJetonConnexion(id)).code)), null);
  const trop = await creerJetonConnexion(id);
  assert.equal(await essayerCode('cliente@example.com', trop.code), null);
  assert.equal((await q(`select 1 from login_tokens where user_id = $1 and used_at is null`, [id])).length, 1, 'le lien de l\'e-mail reste bon');
});

test('adresses e-mail et liens saisis', () => {
  assert.equal(normaliserEmail('  Jean@Example.COM '), 'jean@example.com');
  assert.equal(normaliserEmail('pas-une-adresse'), null);
  assert.equal(normaliserEmail('a@b.c<script>'), null);
  assert.equal(urlSure('javascript:alert(1)'), null);
  assert.equal(urlSure('https://calendly.com/moi'), 'https://calendly.com/moi');
});

test('commentaires : les liens sont reconnus, le texte ordinaire passe', async () => {
  const { contientLien } = await import('../src/lib/securite');
  for (const t of ['voir https://exemple.com', 'www.site.fr', 'mon canal t.me/truc', 'exemple.com', 'http://a.b']) assert.equal(contientLien(t), true, t);
  for (const t of ['Merci, super leçon.', 'On fait 3.5 % de marge', 'Fin de la phrase.Puis la suite', 'etc. et voilà']) assert.equal(contientLien(t), false, t);
});

test('une question à dérouler et un tableau restent sûrs', () => {
  const q = markdownVersHtml('+++ Une <b>question</b> ?\nSa **réponse**.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n+++\n\n+++ Une autre\nOui.\n+++');
  assert.equal(q.match(/<details class="derouler">/g)?.length, 2);
  assert.match(q, /<summary>Une &lt;b&gt;question&lt;\/b&gt; \?<\/summary>/);
  assert.match(q, /<div class="tableau-boite"><table>[\s\S]*<\/table><\/div>/);
});

test('un texte se découpe en onglets à partir de deux titres', () => {
  assert.deepEqual(parties('# Résumé\nun\n\n# Règles\n## a\n```\n# pas un titre\n```'), [
    { cle: 'resume', titre: 'Résumé', texte: 'un\n\n' },
    { cle: 'regles', titre: 'Règles', texte: '## a\n```\n# pas un titre\n```\n' },
  ]);
  assert.deepEqual(parties('# Seul\ntexte'), []);
  assert.deepEqual(parties('avant\n# a\n# b'), []);
  assert.equal(parties('# Commentaires\n# a')[0].cle, 'partie-1');
});
