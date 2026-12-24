// Les ventes du studio par Whop, avec un faux serveur (aucun appel réel) : la page de paiement du site, la carte gardée,
// l'offre en un clic, l'étape de la banque, les échéances que le studio débite lui-même, les réponses perdues, les
// remboursements, les litiges et les événements. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.RESEND_API_KEY = 're_essai';
process.env.MAIL_FROM = 'Shop <shop@example.com>';
process.env.SITE_URL = 'https://shop.example.com';

import { q, one } from '../src/lib/db';
import { signerWhop } from '../src/lib/paiements/whop';
import { finaliserSession, passerCommande, verifierCaisse, type Commande, type Visiteur } from '../src/lib/studio/ventes/caisse';
import { caisseParJeton, type Caisse } from '../src/lib/studio/ventes/jeton';
import { accepterOffre, verifierLigne } from '../src/lib/studio/ventes/offre';
import { lireAbonnement, pageCarte, payerRetard, renouveler, resilierAbonnement } from '../src/lib/studio/ventes/abonnements';
import { rembourser } from '../src/lib/studio/ventes/remboursements';
import { lignesDuDebit } from '../src/lib/studio/ventes/lignes';
import { cleWhop, ecrireReglagesVentes } from '../src/lib/studio/ventes/reglages';
import { recevoirWhopVentes } from '../src/lib/studio/ventes/webhook';
import { etatPageWhop, lirePageWhop, payerPageWhop } from '../src/lib/studio/ventes/fournisseurs/whop';
import { verifierCleWhop } from '../src/lib/studio/ventes/fournisseurs/whop-api';

type Objet = Record<string, unknown>;
type Sort = 'ok' | 'refus' | 'banque' | 'lent';
let compteur = 0;

class FauxWhop {
  paiements: Objet[] = []; cartes: Objet[] = []; remboursements: Objet[] = []; litiges = new Map<string, Objet>();
  vus = new Map<string, { corps: string; reponse: Objet }>(); journal: { methode: string; chemin: string; corps: Objet; cle: string | null }[] = [];
  /** Ce que la banque répondra au prochain paiement. */
  sort: Sort = 'ok';
  /** La réponse de la prochaine création se perd en route, alors que Whop l'a exécutée. */
  perdre = 0;
  /** Le total que Whop compte, en plus ou en moins du prix demandé. */
  ecart = 0;
  id(p: string) { return `${p}_${'x'.repeat(8)}${++compteur}`; }
  creer(liste: Objet[], prefixe: string, c: Objet): Objet {
    const v = c.variant as Objet | undefined, total = v ? Number(v.initial_price) + this.ecart : 0;
    const o: Objet = {
      id: this.id(prefixe), object: 'payment', metadata: c.metadata, created_at: new Date().toISOString(), client_secret: this.id('cs'), currency: String(v?.currency ?? c.currency),
      total: { amount: total.toFixed(2), currency: v?.currency }, refunded_amount: { amount: '0.00', currency: v?.currency }, member_id: null, payment_method_id: null, sort: this.sort,
      member: c.member_id ?? this.id('mber'), carte: c.payment_method_id ?? this.id('payt'), intention: 'processing',
    };
    this.decider(o); liste.unshift(o); return o;
  }
  decider(o: Objet) {
    if (o.sort === 'ok') { o.intention = 'succeeded'; o.member_id = o.member; o.payment_method_id = o.carte; }
    if (o.sort === 'refus') { o.intention = 'requires_confirmation'; o.erreur = { code: 'card_declined', decline_code: 'insufficient_funds', message: 'Insufficient funds' }; }
    if (o.sort === 'banque') o.intention = 'requires_action';
  }
  /** L'acheteur répond à sa banque. */
  confirmer(o: Objet, oui = true) { o.sort = oui ? 'ok' : 'refus'; this.decider(o); }
  vue = (o: Objet): Objet => (String(o.id).startsWith('rf_') ? o : { ...o, status: o.intention === 'succeeded' ? 'paid' : o.intention === 'canceled' ? 'void' : 'open', sort: undefined, intention: undefined, member: undefined, carte: undefined });
  repondre = (hote: string, methode: string, chemin: string, corps: Objet, h: Headers): { statut?: number; corps: unknown } => {
    const refus = (statut: number, code: string) => ({ statut, corps: { error: { type: code, message: code } } });
    if (hote !== (CLE.startsWith('bac') ? 'sandbox-api.whop.com' : 'api.whop.com') || h.get('authorization') !== `Bearer ${CLE}`) return refus(401, 'unauthorized');
    const [route, requete] = chemin.split('?'), p = route.split('/').filter(Boolean), params = new URLSearchParams(requete), cle = h.get('idempotency-key');
    this.journal.push({ methode, chemin, corps, cle });
    if (route === '/accounts/me') return { corps: { id: 'biz_essai' } };
    if (methode === 'POST') {
      assert.ok(cle, `no idempotency key on ${chemin}`);
      const vu = this.vus.get(cle);
      if (vu) return vu.corps === JSON.stringify(corps) ? { corps: this.vue(vu.reponse) } : refus(400, 'idempotency_key_mismatch');
      const garder = (reponse: Objet) => { this.vus.set(cle, { corps: JSON.stringify(corps), reponse }); if (this.perdre > 0) { this.perdre--; throw new TypeError('fetch failed'); } return { corps: this.vue(reponse) }; };
      if (route === '/payments') {
        assert.equal((corps.variant as Objet).override_tax_type, 'inclusive');
        return garder(this.creer(this.paiements, 'pay', corps));
      }
      if (route === '/setup_intents') return garder(this.creer(this.cartes, 'sint', corps));
      const o = this.paiements.find((x) => x.id === p[1])!;
      if (p[2] === 'void') { if (o.intention === 'succeeded') return refus(409, 'conflict'); o.intention = 'canceled'; return garder(o); }
      if (p[2] === 'refund') return garder(this.rendre(o, corps.partial_amount as number | undefined, corps.metadata as Objet));
    }
    const liste = p[0] === 'payments' ? this.paiements : p[0] === 'setup_intents' ? this.cartes : p[0] === 'refunds' ? this.remboursements : null;
    if (p[0] === 'disputes') return { corps: this.litiges.get(p[1]) ?? { data: [], page_info: {} } };
    if (p[0] === 'members') return { corps: { data: [], page_info: {} } };
    if (!liste) throw new Error(`Faux Whop : ${methode} ${chemin}`);
    if (!p[1]) {
      const gardes = liste.filter((o) => (!params.get('member_id') || o.member_id === params.get('member_id') || o.member === params.get('member_id')) && (!params.get('payment_id') || o.payment_id === params.get('payment_id'))
        && (!params.get('created_after') || String(o.created_at) >= params.get('created_after')!));
      return { corps: { data: gardes.map(this.vue), page_info: { has_next_page: false, end_cursor: null } } };
    }
    const o = liste.find((x) => x.id === p[1]);
    if (!o) return refus(404, 'not_found');
    return { corps: p[2] === 'status' ? { status: o.intention, client_secret: o.client_secret, last_payment_error: o.erreur ?? null } : this.vue(o) };
  };
  rendre(o: Objet, montant?: number, metadata: Objet = {}): Objet {
    const total = o.total as { amount: string; currency: string }, deja = o.refunded_amount as { amount: string; currency: string };
    const x = montant ?? Number(total.amount) - Number(deja.amount);
    o.refunded_amount = { amount: (Number(deja.amount) + x).toFixed(2), currency: total.currency };
    // La forme mesurée dans l'environnement de test de Whop : le montant en nombre, la devise à côté.
    const r = { id: this.id('rf'), amount: x, currency: total.currency, status: 'succeeded', payment_id: o.id, payment: { id: o.id }, metadata };
    this.remboursements.unshift(r); return r;
  }
  envois = (route: string) => this.journal.filter((j) => j.methode === 'POST' && j.chemin === route);
}

let CLE = 'cle_whop_essai_00000000', SECRET = 'ws_essai_secret_des_ventes_1234';
let faux: FauxWhop | null = null;
const mails: { to: string; subject: string; text: string }[] = [];
globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(entree instanceof Request ? entree.url : entree));
  if (url.hostname === 'api.resend.com') {
    const m = JSON.parse(String(init!.body)) as { to: string[]; subject: string; text: string };
    mails.push({ ...m, to: m.to[0] });
    return Response.json({ id: `mail_${randomUUID()}` });
  }
  if (url.hostname.endsWith('whop.com') && faux) {
    const h = new Headers(init?.headers);
    assert.equal(h.get('api-version-date'), '2026-12-16-2');
    const r = faux.repondre(url.hostname, init?.method ?? 'GET', `${url.pathname.replace('/api/v1', '')}${url.search}`, init?.body ? (JSON.parse(String(init.body)) as Objet) : {}, h);
    return Response.json(r.corps, { status: r.statut ?? 200 });
  }
  throw new Error(`Unexpected request: ${url.href}`);
}) as typeof fetch;

async function avecWhop(fn: (w: FauxWhop) => Promise<void>): Promise<void> {
  const w = faux = new FauxWhop();
  process.env.WHOP_API_KEY = CLE; process.env.WHOP_WEBHOOK_SECRET = SECRET;
  await ecrireReglagesVentes({ fournisseur: 'whop', devise: 'EUR', un_clic_minutes: 60 });
  try { await fn(w); } finally {
    faux = null; delete process.env.WHOP_API_KEY; delete process.env.WHOP_WEBHOOK_SECRET;
    await ecrireReglagesVentes({ fournisseur: 'test', devise: 'USD', un_clic_minutes: 60 });
  }
}

// ── De quoi vendre ──────────────────────────────────────────────────────────────────────────────────────────
const cours = async () => (await one<{ id: string }>(`insert into products (slug, title) values ($1, 'Course') returning id`, [`w-${++compteur}`]))!.id;
async function prix(o: { cents?: number; type?: string; fois?: number; essai?: number; cours?: string; nom?: string } = {}): Promise<string> {
  const id = (await one<{ id: string }>(`insert into offers (name, grants) values ($1, $2::text::jsonb) returning id`, [o.nom ?? 'Offer', JSON.stringify(o.cours ? { courses: [o.cours] } : {})]))!.id;
  const type = o.type ?? 'one_time';
  return (await one<{ id: string }>(`insert into prices (offer_id, label, type, amount_cents, currency, interval, interval_count, installments, trial_days, setup_fee_cents) values ($1,'',$2,$3,'EUR',$4,1,$5,$6,0) returning id`,
    [id, type, o.cents ?? 10000, type === 'one_time' ? null : 'month', o.fois ?? null, o.essai ?? 0]))!.id;
}
interface Monde { caisse: string; upsell: string }
async function tunnel(principal: string, bumps: string[] = [], up?: string): Promise<Monde> {
  const n = ++compteur;
  const f = (await one<{ id: string }>(`insert into funnels (name, slug) values ($1, $1) returning id`, [`w${n}`]))!.id;
  const etape = async (kind: string, position: number, publiee = true) => (await one<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position, published) values ($1,$2,$2,$2,$3,$4) returning id`, [f, kind, position, publiee]))!.id;
  const caisse = await etape('checkout', 1), upsell = await etape('upsell', 2, Boolean(up));
  await etape('thankyou', 3);
  await q(`insert into step_prices (step_id, price_id, role) values ($1,$2,'main')`, [caisse, principal]);
  for (const b of bumps) await q(`insert into step_prices (step_id, price_id, role) values ($1,$2,'bump')`, [caisse, b]);
  if (up) await q(`insert into step_prices (step_id, price_id, role) values ($1,$2,'main')`, [upsell, up]);
  return { caisse, upsell };
}
const cle = () => (randomUUID() + randomUUID()).replace(/-/g, '').slice(0, 43);
const VISITEUR: Visiteur = { contact: null, affilieId: null, touch: null, avant: null };
const bon = (m: Monde, prixId: string, total: number, bumps: string[] = []): Commande => ({ etapeId: m.caisse, cle: cle(), prixId, bumps, code: null, total, email: `whop${++compteur}@example.com`, prenom: 'Ada', nom: 'Example', adresse: null });
const pageDe = (url: string) => { assert.match(url, /^\/paiement\/whop\?s=wp_[A-Za-z0-9_-]{32}(&t=x)?$/); return url.split('s=')[1].split('&')[0]; };
async function commander(c: Commande): Promise<{ caisse: Caisse; page: string }> {
  const r = await passerCommande(c, VISITEUR);
  assert.ok(r.ok, r.ok ? '' : r.erreur);
  return { caisse: (await caisseParJeton(r.jeton))!, page: pageDe(r.url) };
}
const relire = async (c: Caisse): Promise<Caisse> => ({ ...c, ...(await one<Caisse>(`select c.customer_ref, c.payment_method_ref, c.status, c.one_click_until, s.status as statut_vente from checkouts c join sales s on s.id = c.sale_id where c.id = $1`, [c.id]))! });
const jeton = () => `ctok_${'a'.repeat(12)}${++compteur}`;
async function acheter(c: Commande): Promise<{ caisse: Caisse; page: string }> {
  const r = await commander(c);
  assert.equal((await payerPageWhop(r.page, jeton())).etat, 'paye');
  assert.equal((await finaliserSession(r.page)).etat, 'payee');
  return { caisse: await relire(r.caisse), page: r.page };
}
const debits = (saleId: string) => q<{ id: string; amount_cents: number; refunded_cents: number; status: string; kind: string; provider_ref: string; dispute_status: string | null }>(`select id, amount_cents, refunded_cents, status, kind, provider_ref, dispute_status from charges where sale_id = $1 order by at`, [saleId]);
const reussis = async (saleId: string) => (await debits(saleId)).filter((d) => d.status !== 'failed').map((d) => d.amount_cents);
const ouvert = async (email: string, coursId: string) => Boolean(await one(`select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable where o.email = $1 and i.product_uuid = $2 and o.provider = 'studio'`, [email, `formation:${coursId}`]));
const avancer = (id: string) => q(`update subscriptions set current_period_end = now() - interval '1 minute', next_retry_at = case when next_retry_at is null then null else now() - interval '1 minute' end where id = $1`, [id]);
const aboDe = async (saleId: string) => (await one<{ id: string }>(`select id from subscriptions where sale_id = $1`, [saleId]))!.id;
let ev = 0;
async function evenement(type: string, data: Objet, id = `msg_vente_${++ev}`, secret = SECRET) {
  const corps = JSON.stringify({ type, data }), ts = String(Math.floor(Date.now() / 1000));
  return recevoirWhopVentes(corps, new Headers({ 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${signerWhop(secret, id, ts, corps)}` }));
}

// ── La clé ──────────────────────────────────────────────────────────────────────────────────────────────────
test('Whop : la clé dit elle-même son compte, réel ou bac à sable', () => avecWhop(async (w) => {
  assert.equal(await verifierCleWhop(CLE), null);
  assert.equal(await verifierCleWhop('une_autre_cle_0000000000'), 'Whop rejected this key.');
  assert.equal(await cleWhop(), 'live');
  const vrai = w.repondre;
  w.repondre = (...a) => (a[2].startsWith('/members') ? { statut: 403, corps: { error: { type: 'forbidden' } } } : vrai(...a));
  assert.match((await verifierCleWhop(CLE))!, /member:basic:read/);
  w.repondre = vrai;
  const avant = CLE;
  CLE = process.env.WHOP_API_KEY = 'bac_a_sable_000000000000';
  try {
    assert.equal(await cleWhop(), 'test');
    // Le bac à sable accepte la carte d'essai de n'importe qui : hors développement, un inconnu n'y achète rien.
    const env = process.env as Record<string, string | undefined>, mode = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try { const p = await prix(); const r = await passerCommande(bon(await tunnel(p), p, 10000), VISITEUR); assert.ok(!r.ok && /isn’t taking orders yet/.test(r.erreur)); } finally { env.NODE_ENV = mode; }
  } finally { CLE = avant; }
}));

// ── Le bon de commande ──────────────────────────────────────────────────────────────────────────────────────
test('Whop : un seul paiement avec le bump, la carte gardée, une seule livraison', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ cours: c1, nom: 'Course' }), b = await prix({ cents: 1999 }), u = await prix({ cents: 5000 });
  const m = await tunnel(p, [b], u);
  const c = bon(m, p, 11999, [b]);
  const { caisse, page } = await commander(c);
  assert.deepEqual((await lirePageWhop(page))!.lines.map((l) => l.montant_cents), [10000, 1999]);
  // Le même formulaire renvoyé rend la même page.
  assert.equal((await commander(c)).page, page);
  const [x, y] = await Promise.all([payerPageWhop(page, jeton()), payerPageWhop(page, jeton())]);
  assert.deepEqual([x.etat, y.etat].sort(), ['en_cours', 'paye']);
  assert.equal(w.paiements.length, 1);
  const envoi = w.envois('/payments')[0].corps;
  assert.deepEqual([(envoi.variant as Objet).initial_price, (envoi.variant as Objet).currency, envoi.email], [119.99, 'eur', c.email]);
  await Promise.all([finaliserSession(page), evenement('payment.succeeded', { id: w.paiements[0].id, metadata: w.paiements[0].metadata }), finaliserSession(page)]);
  assert.deepEqual(await reussis(caisse.sale_id), [11999]);
  assert.deepEqual((await lignesDuDebit((await debits(caisse.sale_id))[0].id)).map((l) => l.amount_cents), [10000, 1999]);
  assert.ok(await ouvert(c.email, c1));
  const apres = await relire(caisse);
  assert.deepEqual([apres.customer_ref, apres.payment_method_ref], [w.paiements[0].member, w.paiements[0].carte]);
  // Repayer une page déjà payée ne débite rien.
  assert.equal((await payerPageWhop(page, jeton())).etat, 'paye');
  assert.equal(w.paiements.length, 1);

  // L'offre en un clic : deux clics, un débit.
  const clics = await Promise.all([1, 2].map(() => accepterOffre(m.upsell, apres, { prixId: u, montantVu: 5000 })));
  for (const r of clics) assert.ok(r.ok && /\/thankyou$/.test(r.url));
  assert.deepEqual(await reussis(caisse.sale_id), [11999, 5000]);
  const clic = w.envois('/payments')[1].corps;
  assert.deepEqual([clic.member_id, clic.payment_method_id, clic.off_session], [apres.customer_ref, apres.payment_method_ref, false]);
}));

test('Whop : carte refusée, l\'essai est annulé avant le suivant', () => avecWhop(async (w) => {
  const p = await prix(), m = await tunnel(p);
  const { caisse, page } = await commander(bon(m, p, 10000));
  w.sort = 'refus';
  const r = await payerPageWhop(page, jeton());
  assert.ok(r.etat === 'refuse' && /insufficient funds/.test(r.message));
  assert.equal(w.paiements[0].intention, 'canceled');
  assert.equal((await finaliserSession(page)).etat, 'ouverte');
  w.sort = 'ok';
  assert.equal((await payerPageWhop(page, jeton())).etat, 'paye');
  await finaliserSession(page);
  assert.deepEqual(await reussis(caisse.sale_id), [10000]);
}));

test('Whop : l\'étape de la banque, ou une autre carte à la place, sans débiter deux fois', () => avecWhop(async (w) => {
  const p = await prix(), m = await tunnel(p);
  const a = await commander(bon(m, p, 10000));
  w.sort = 'banque';
  const r = await payerPageWhop(a.page, jeton());
  assert.ok(r.etat === 'action' && r.secret === w.paiements[0].client_secret);
  assert.deepEqual(await etatPageWhop((await lirePageWhop(a.page))!), { secret: r.secret });
  w.confirmer(w.paiements[0]);
  assert.equal((await finaliserSession(a.page)).etat, 'payee');
  // Une autre carte : le paiement laissé à la banque est annulé d'abord.
  const b = await commander(bon(m, p, 10000));
  await payerPageWhop(b.page, jeton());
  w.sort = 'ok';
  assert.equal((await payerPageWhop(b.page, jeton())).etat, 'paye');
  assert.deepEqual(w.paiements.slice(0, 2).map((x) => x.intention), ['succeeded', 'canceled']);
}));

test('Whop : une réponse perdue se retrouve, un montant trop bas ne livre rien', () => avecWhop(async (w) => {
  const p = await prix(), m = await tunnel(p);
  const { caisse, page } = await commander(bon(m, p, 10000));
  w.perdre = 1;
  // La deuxième demande porte la même clé : Whop rend le premier paiement.
  const r = await payerPageWhop(page, jeton()).catch(() => null);
  assert.equal(r?.etat, 'paye');
  assert.equal((await finaliserSession(page)).etat, 'payee');
  assert.equal(w.paiements.length, 1);
  assert.deepEqual(await reussis(caisse.sale_id), [10000]);

  const court = await commander(bon(m, p, 10000));
  w.ecart = -5;
  await payerPageWhop(court.page, jeton());
  await assert.rejects(finaliserSession(court.page), /9500 received, 10000 expected/);
  assert.deepEqual(await reussis(court.caisse.sale_id), []);
}));

test('Whop : page abandonnée, la réservation se rend ; un paiement de dernière minute est gardé', () => avecWhop(async (w) => {
  const p = await prix(), m = await tunnel(p);
  const a = await commander(bon(m, p, 10000));
  w.sort = 'banque'; await payerPageWhop(a.page, jeton());
  await verifierCaisse(a.caisse.id, 1);
  assert.equal(w.paiements[0].intention, 'canceled');
  assert.equal((await one<{ status: string }>(`select status from sales where id = $1`, [a.caisse.sale_id]))!.status, 'failed');
  assert.equal((await payerPageWhop(a.page, jeton())).etat, 'fermee');
  const b = await commander(bon(m, p, 10000));
  await payerPageWhop(b.page, jeton());
  w.confirmer(w.paiements[0]);
  await verifierCaisse(b.caisse.id, 1);
  assert.deepEqual(await reussis(b.caisse.sale_id), [10000]);
  // Une page dont le temps est passé, laissée à la banque : annulée à la première lecture.
  const c = await commander(bon(m, p, 10000));
  await payerPageWhop(c.page, jeton());
  await q(`update whop_pages set expires_at = now() - interval '1 minute' where id = $1`, [c.page]);
  assert.equal((await finaliserSession(c.page)).etat, 'expiree');
  assert.equal(w.paiements[0].intention, 'canceled');
}));

// ── L'offre en un clic ──────────────────────────────────────────────────────────────────────────────────────
test('Whop : un clic refusé, puis confirmé avec la banque, puis perdu en route', () => avecWhop(async (w) => {
  const p = await prix(), u = await prix({ cents: 5000 }), m = await tunnel(p, [], u);
  const a = await acheter(bon(m, p, 10000));
  w.sort = 'refus';
  const refuse = await accepterOffre(m.upsell, a.caisse, { prixId: u, montantVu: 5000 });
  assert.ok(!refuse.ok && refuse.carte && /insufficient funds/.test(refuse.erreur));
  w.sort = 'banque';
  const r = await accepterOffre(m.upsell, a.caisse, { prixId: u, montantVu: 5000 });
  assert.ok(r.ok);
  const page = pageDe(r.url);
  // La page reprend le débit commencé ; revenir en arrière et recliquer mène à elle.
  assert.deepEqual(await etatPageWhop((await lirePageWhop(page))!), { secret: w.paiements[0].client_secret });
  const encore = await accepterOffre(m.upsell, a.caisse, { prixId: u, montantVu: 5000 });
  assert.ok(encore.ok && encore.url === r.url);
  w.confirmer(w.paiements[0]);
  const f = await finaliserSession(page);
  assert.ok(f.etat === 'payee' && f.ligneId);
  assert.deepEqual(await reussis(a.caisse.sale_id), [10000, 5000]);

  w.sort = 'ok';
  const b = await acheter(bon(m, p, 10000));
  w.perdre = 1;
  const vrai = w.repondre;
  // Whop débite, mais ni la réponse ni la reprise n'arrivent.
  w.repondre = (...x) => { if (x[1] === 'POST' && x[2] === '/payments') { try { vrai(...x); } catch { /* perdue */ } throw new TypeError('fetch failed'); } return vrai(...x); };
  const perdu = await accepterOffre(m.upsell, b.caisse, { prixId: u, montantVu: 5000 });
  assert.ok(!perdu.ok && /won’t be charged twice/.test(perdu.erreur));
  w.repondre = vrai;
  const l = (await one<{ id: string; attempt: number }>(`select id, attempt from sale_items where sale_id = $1 and step_id = $2`, [b.caisse.sale_id, m.upsell]))!;
  await verifierLigne(l.id, l.attempt); await verifierLigne(l.id, l.attempt);
  assert.deepEqual(await reussis(b.caisse.sale_id), [10000, 5000]);
}));

// ── Les échéances ───────────────────────────────────────────────────────────────────────────────────────────
test('Whop : essai gratuit, la carte seule, puis chaque échéance une seule fois', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ type: 'subscription', cents: 4900, essai: 7, cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 0);
  const { caisse } = await acheter(c);
  assert.equal(w.paiements.length, 0);
  assert.equal(w.cartes.length, 1);
  assert.ok(await ouvert(c.email, c1));
  const id = await aboDe(caisse.sale_id);
  assert.equal((await lireAbonnement(id))!.status, 'trialing');
  await renouveler(id);
  assert.equal(w.paiements.length, 0);
  await avancer(id);
  await Promise.all([renouveler(id), renouveler(id)]);
  assert.deepEqual(await reussis(caisse.sale_id), [4900]);
  const envoi = w.envois('/payments')[0].corps;
  assert.deepEqual([envoi.off_session, envoi.payment_method_id], [true, w.cartes[0].carte]);
  assert.equal((await lireAbonnement(id))!.status, 'active');
  await avancer(id); await renouveler(id);
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900]);
}));

test('Whop : plusieurs fois, le dernier paiement arrête tout et garde l\'accès', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ type: 'payment_plan', cents: 3300, fois: 3, cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 3300);
  const { caisse } = await acheter(c), id = await aboDe(caisse.sale_id);
  for (let i = 0; i < 4; i++) { await avancer(id); await renouveler(id); }
  assert.deepEqual(await reussis(caisse.sale_id), [3300, 3300, 3300]);
  assert.equal((await lireAbonnement(id))!.status, 'completed');
  assert.ok(await ouvert(c.email, c1));
  assert.equal(w.paiements.length, 3);
}));

test('Whop : échéance perdue en route, ou pas encore décidée : retrouvée, jamais refaite', () => avecWhop(async (w) => {
  const p = await prix({ type: 'subscription', cents: 4900 }), m = await tunnel(p);
  const { caisse } = await acheter(bon(m, p, 4900)), id = await aboDe(caisse.sale_id);
  await avancer(id);
  const vrai = w.repondre;
  w.repondre = (...x) => { const r = vrai(...x); if (x[1] === 'POST' && x[2] === '/payments') throw new TypeError('fetch failed'); return r; };
  await assert.rejects(renouveler(id));
  w.repondre = vrai;
  // Whop oublie la clé d'idempotence au bout d'un jour : le débit se retrouve par ses métadonnées.
  w.vus.clear();
  await renouveler(id);
  assert.equal(w.paiements.length, 2);
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900]);

  // Arrêté pendant que la réponse manquait : le débit déjà parti est noté, et aucun autre ne part.
  await avancer(id);
  w.repondre = (...x) => { const r = vrai(...x); if (x[1] === 'POST' && x[2] === '/payments') throw new TypeError('fetch failed'); return r; };
  await assert.rejects(renouveler(id));
  w.repondre = vrai;
  await resilierAbonnement(id, 'maintenant');
  assert.ok(await evenement('payment.succeeded', { id: w.paiements[0].id, metadata: w.paiements[0].metadata }));
  assert.equal(w.paiements.length, 3);
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900, 4900]);
  assert.equal((await lireAbonnement(id))!.status, 'canceled');
}));

test('Whop : échéance refusée, le client change de carte et son retard se règle', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ type: 'subscription', cents: 4900, cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 4900);
  const { caisse } = await acheter(c), id = await aboDe(caisse.sale_id);
  mails.length = 0;
  w.sort = 'refus';
  await avancer(id); await renouveler(id);
  let a = (await lireAbonnement(id))!;
  assert.deepEqual([a.status, a.failed_attempts], ['past_due', 1]);
  assert.equal(mails.filter((x) => /didn’t go through/.test(x.subject)).length, 1);
  assert.equal(w.paiements[0].intention, 'canceled');
  // Ses propres essais ne comptent pas dans les reprises : il peut se tromper de carte sans perdre son accès.
  for (let i = 0; i < 6; i++) await assert.rejects(payerRetard((await lireAbonnement(id))!), /insufficient funds/);
  a = (await lireAbonnement(id))!;
  assert.deepEqual([a.status, a.failed_attempts], ['past_due', 1]);
  assert.ok(await ouvert(c.email, c1));
  w.sort = 'ok';
  const page = pageDe((await pageCarte(a, '/paiement/abonnement?t=x'))!);
  assert.equal((await payerPageWhop(page, jeton())).etat, 'paye');
  const f = await finaliserSession(page);
  assert.deepEqual([f.etat, f.abonnementId], ['payee', id]);
  assert.equal((await lireAbonnement(id))!.status, 'active');
  assert.equal((await relire(caisse)).payment_method_ref, w.cartes[0].carte);
  assert.equal(w.envois('/payments').at(-1)!.corps.payment_method_id, w.cartes[0].carte);
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900]);
  // Une deuxième carte, puis l'ancienne page rouverte : la carte la plus récente reste.
  const page2 = pageDe((await pageCarte((await lireAbonnement(id))!, '/'))!);
  await payerPageWhop(page2, jeton()); await finaliserSession(page2); await finaliserSession(page);
  assert.equal((await relire(caisse)).payment_method_ref, w.cartes[0].carte);
}));

test('Whop : le client paie son retard, sa banque le lui fait confirmer', () => avecWhop(async (w) => {
  const p = await prix({ type: 'subscription', cents: 4900 }), m = await tunnel(p);
  const { caisse } = await acheter(bon(m, p, 4900)), id = await aboDe(caisse.sale_id);
  w.sort = 'banque';
  await avancer(id); await renouveler(id);
  assert.equal((await lireAbonnement(id))!.status, 'past_due');
  assert.equal(w.paiements[0].intention, 'canceled');
  const confirmer = async () => payerRetard((await lireAbonnement(id))!).then(() => assert.fail(), (e: Error & { page?: string }) => pageDe(e.page!));
  const page = await confirmer();
  const attendu = { secret: w.paiements[0].client_secret };
  assert.deepEqual(await etatPageWhop((await lirePageWhop(page))!), attendu);
  // Un deuxième clic reprend le même paiement sur une nouvelle page, et ferme l'ancienne.
  const page2 = await confirmer();
  assert.deepEqual(await etatPageWhop((await lirePageWhop(page2))!), attendu);
  assert.equal((await payerPageWhop(page, jeton())).etat, 'fermee');
  // Il prend une autre carte : elle paie, et elle est gardée.
  w.sort = 'ok';
  assert.equal((await payerPageWhop(page2, jeton())).etat, 'paye');
  const [x] = await Promise.all([finaliserSession(page2), evenement('payment.succeeded', { id: w.paiements[0].id, metadata: w.paiements[0].metadata })]);
  assert.equal(x.etat, 'payee');
  assert.equal((await lireAbonnement(id))!.status, 'active');
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900]);
  assert.equal((await relire(caisse)).payment_method_ref, w.paiements[0].carte);
  // Un mois plus tard, la vieille page rouverte ne paie pas l'échéance suivante.
  await avancer(id); w.sort = 'refus'; await renouveler(id);
  await finaliserSession(page2);
  assert.equal((await lireAbonnement(id))!.status, 'past_due');
}));

// ── Remboursements, litiges, événements ─────────────────────────────────────────────────────────────────────
test('Whop : rembourser ici ou chez Whop, une seule fois chacun', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 10000);
  const { caisse } = await acheter(c), [d] = await debits(caisse.sale_id), pay = w.paiements[0];
  const ligne = (await one<{ id: string }>(`select id from sale_items where sale_id = $1`, [caisse.sale_id]))!.id;
  await rembourser(d.id, [{ sale_item_id: ligne, amount_cents: 2500 }], null, null);
  assert.equal(w.envois(`/payments/${pay.id}/refund`)[0].corps.partial_amount, 25);
  await evenement('refund.created', { id: w.remboursements[0].id, payment_id: pay.id });
  assert.equal((await debits(caisse.sale_id))[0].refunded_cents, 2500);
  assert.ok(await ouvert(c.email, c1));
  w.rendre(pay);
  const ext = { id: w.remboursements[0].id, payment: { id: pay.id } };
  await Promise.all([evenement('refund.created', ext), evenement('refund.updated', ext)]);
  const [fin] = await debits(caisse.sale_id);
  assert.deepEqual([fin.refunded_cents, fin.status], [10000, 'refunded']);
  assert.equal(await ouvert(c.email, c1), false);
  assert.equal((await q(`select 1 from refunds where charge_id = $1 and reason = 'Refunded in Whop'`, [d.id])).length, 1);
}));

test('Whop : litige ouvert, gagné, puis évité par un remboursement', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 10000);
  const { caisse } = await acheter(c), pay = w.paiements[0];
  const litige = async (status: string) => {
    w.litiges.set('dspt_1', { id: 'dspt_1', status, amount: 100, currency: 'eur', payment: { id: pay.id, amount: 100, currency: 'eur' } });
    assert.equal((await evenement('dispute.updated', { id: 'dspt_1', payment: { id: pay.id } }))?.statut, 200);
  };
  await litige('warning_needs_response');
  assert.ok(await ouvert(c.email, c1));
  await litige('needs_response');
  assert.equal(await ouvert(c.email, c1), false);
  await litige('won');
  assert.ok(await ouvert(c.email, c1));
  await litige('prevented');
  const [d] = await debits(caisse.sale_id);
  assert.deepEqual([d.dispute_status, d.refunded_cents], ['lost', 10000]);
  assert.equal(await ouvert(c.email, c1), false);
}));

test('Whop : un litige perdu sur une échéance arrête l\'abonnement, plus rien n\'est débité', () => avecWhop(async (w) => {
  const c1 = await cours(), p = await prix({ type: 'subscription', cents: 4900, cours: c1 }), m = await tunnel(p);
  const c = bon(m, p, 4900);
  const { caisse } = await acheter(c), id = await aboDe(caisse.sale_id);
  await avancer(id); await renouveler(id);
  assert.deepEqual(await reussis(caisse.sale_id), [4900, 4900]);
  const pay = w.paiements[1];
  w.litiges.set('dspt_mois', { id: 'dspt_mois', status: 'lost', amount: 49, currency: 'eur', payment: { id: pay.id, amount: 49, currency: 'eur' } });
  assert.equal((await evenement('dispute.updated', { id: 'dspt_mois', payment: { id: pay.id } }))?.statut, 200);
  assert.equal(await ouvert(c.email, c1), false);
  assert.equal((await lireAbonnement(id))!.status, 'canceled');
  await avancer(id); await renouveler(id);
  assert.equal(w.paiements.length, 2);
}));

test('Whop : l\'événement seul suffit à livrer ; ceux de l\'espace membre et les fausses signatures passent leur chemin', () => avecWhop(async (w) => {
  const p = await prix(), m = await tunnel(p);
  const { caisse, page } = await commander(bon(m, p, 10000));
  await payerPageWhop(page, jeton());
  const pay = w.paiements[0];
  assert.equal(await evenement('payment.succeeded', { id: pay.id, metadata: pay.metadata }, 'msg_faux', 'ws_un_autre_secret_000000'), null);
  assert.deepEqual(await reussis(caisse.sale_id), []);
  // Sans métadonnées dans l'événement, elles se relisent chez Whop.
  assert.equal((await evenement('payment.succeeded', { id: pay.id }, 'msg_une_fois'))?.statut, 200);
  assert.equal((await evenement('payment.succeeded', { id: pay.id }, 'msg_une_fois'))?.corps.doublon, true);
  assert.deepEqual(await reussis(caisse.sale_id), [10000]);
  assert.equal(await evenement('membership.activated', { id: 'mem_x', status: 'active' }), null);
  assert.equal(await evenement('payment.succeeded', { id: 'pay_ailleurs', metadata: {} }), null);
  assert.equal(await evenement('refund.created', { id: 'rf_x', payment_id: 'pay_ailleurs' }), null);
}));
