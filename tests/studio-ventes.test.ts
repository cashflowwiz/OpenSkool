// Les ventes du studio : calcul d'une commande, passage en caisse, coupons et places limitées, offre en un clic,
// remboursements et accès, abonnements, mode d'essai fermé aux inconnus, puis Stripe avec un faux serveur (aucun appel
// réel : chaque requête envoyée est vérifiée, et l'état qu'on relit vient de la simulation). Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';

process.env.RESEND_API_KEY = 're_essai';
process.env.MAIL_FROM = 'Shop <shop@example.com>';
process.env.SITE_URL = 'https://shop.example.com';

import { ajouterIntervalle, calculer, phraseAccord, phraseSuite, type CouponVente, type PrixVente } from '../src/lib/studio/ventes/calcul';
import { q, one } from '../src/lib/db';
import { passerCommande, type Commande, type Visiteur } from '../src/lib/studio/ventes/caisse';
import { caisseParJeton, type Caisse } from '../src/lib/studio/ventes/jeton';
import { accepterOffre, payerLigneEssai, refuserOffre, verifierLigne } from '../src/lib/studio/ventes/offre';
import { renouveler, resilierAbonnement, changerCarteEssai, lireAbonnement, periodeSuivante } from '../src/lib/studio/ventes/abonnements';
import { rembourser, repartir } from '../src/lib/studio/ventes/remboursements';
import { bonAvant } from '../src/lib/studio/ventes/lecture';
import { envoyerRecu } from '../src/lib/studio/ventes/recu';
import { lignesDuDebit } from '../src/lib/studio/ventes/lignes';
import { ecrireReglagesVentes } from '../src/lib/studio/ventes/reglages';
import { confirmerVente } from '../src/lib/studio/ventes/confirmation';
import { recevoirStripeVentes } from '../src/lib/studio/ventes/webhook';
import { finaliserSession } from '../src/lib/studio/ventes/caisse';
import { ajouterPrix, creerOffre, ecrireCoupon, lireDons, lireOffre, lirePrix, listeCoupons, modifierPrix, prixDeLOffre } from '../src/lib/studio/ventes/catalogue';
import { chercherAbonnements, chercherVentes, debitsDeFiche, lireFiche, resumeVentes } from '../src/lib/studio/ventes/liste';
import { ecrireCsv } from '../src/lib/studio/contacts-outils/csv';
import { importerContacts } from '../src/lib/studio/contacts-outils/import';
import { effacerContact } from '../src/lib/studio/contacts';

// ── Le calcul ───────────────────────────────────────────────────────────────────────────────────────────────
const prix = (o: Partial<PrixVente> = {}): PrixVente => ({ id: randomUUID(), offer_id: 'o1', offre: 'Course', label: '', type: 'one_time', amount_cents: 10000, currency: 'USD', interval: null, interval_count: 1, installments: null, trial_days: 0, setup_fee_cents: 0, ...o });
const mensuel = (o: Partial<PrixVente> = {}) => prix({ type: 'subscription', interval: 'month', amount_cents: 4900, ...o });
const coupon = (o: Partial<CouponVente> = {}): CouponVente => ({ code: 'X', kind: 'percent', value: 20, currency: null, offer_ids: [], recurring: false, ...o });
const LE = new Date('2026-01-31T10:00:00Z');

test('total : offre, bump et coupon en pourcentage', () => {
  const c = calculer([{ prix: prix(), role: 'main' }, { prix: prix({ offer_id: 'o2', offre: 'Notes', amount_cents: 1999 }), role: 'bump' }], coupon(), LE);
  assert.deepEqual(c.lignes.map((l) => l.aujourdhui_cents), [8000, 1599]);
  assert.equal(c.total_cents, 9599);
  assert.equal(c.remise_cents, 2400);
});
test('un coupon fixe se répartit une seule fois, sans descendre sous zéro', () => {
  const c = calculer([{ prix: prix({ amount_cents: 3000 }), role: 'main' }, { prix: prix({ amount_cents: 2500 }), role: 'bump' }], coupon({ kind: 'fixed', value: 4000, currency: 'USD' }), LE);
  assert.deepEqual(c.lignes.map((l) => l.remise_cents), [3000, 1000]);
  assert.equal(calculer([{ prix: prix({ amount_cents: 3000 }), role: 'main' }], coupon({ kind: 'fixed', value: 4000, currency: 'EUR' }), LE).total_cents, 3000);
});
test('un coupon limité à une offre ne touche pas les autres', () => {
  const c = calculer([{ prix: prix(), role: 'main' }, { prix: prix({ offer_id: 'o2' }), role: 'bump' }], coupon({ offer_ids: ['o2'], value: 50 }), LE);
  assert.deepEqual(c.lignes.map((l) => l.aujourdhui_cents), [10000, 5000]);
});
test('essai gratuit : rien que les frais aujourd\'hui, la remise au premier vrai paiement', () => {
  const c = calculer([{ prix: mensuel({ trial_days: 14, setup_fee_cents: 900 }), role: 'main' }], coupon({ value: 50 }), LE);
  assert.equal(c.total_cents, 900);
  const s = c.lignes[0].suite!;
  assert.equal(s.first_at, '2026-02-14T10:00:00.000Z');
  assert.deepEqual([s.amount_cents, s.next_discount_cents, s.trial], [4900, 2450, true]);
  assert.equal(phraseSuite(s, 'USD'), '$49 every month from Feb 14, 2026 ($24.50 for the first one), until you cancel');
});
test('abonnement avec frais et coupon récurrent : les frais ne baissent pas, chaque paiement baisse', () => {
  const c = calculer([{ prix: mensuel({ setup_fee_cents: 1000 }), role: 'main' }], coupon({ value: 10, recurring: true }), LE);
  assert.equal(c.total_cents, 1000 + 4410);
  assert.deepEqual([c.lignes[0].suite!.amount_cents, c.lignes[0].suite!.next_discount_cents], [4410, 0]);
  assert.equal(c.lignes[0].suite!.first_at, '2026-02-28T10:00:00.000Z');
});
test('plusieurs fois : le premier paiement aujourd\'hui, le reste ensuite ; avec un essai, tous ensuite', () => {
  const p = prix({ type: 'payment_plan', interval: 'month', installments: 3, amount_cents: 9700 });
  const c = calculer([{ prix: p, role: 'main' }], null, LE);
  assert.deepEqual([c.total_cents, c.lignes[0].suite!.installments_left], [9700, 2]);
  assert.equal(phraseSuite(c.lignes[0].suite!, 'USD'), '2 more payments of $97, every month from Feb 28, 2026');
  const e = calculer([{ prix: { ...p, trial_days: 7 }, role: 'main' }], null, LE);
  assert.deepEqual([e.total_cents, e.lignes[0].suite!.installments_left], [0, 3]);
});
test('l\'accord dit le renouvellement et la carte gardée, et rien quand rien ne suit', () => {
  const simple = calculer([{ prix: prix(), role: 'main' }], null, LE);
  assert.equal(phraseAccord(simple, { offresSuivantes: false }), '');
  assert.match(phraseAccord(simple, { offresSuivantes: true }), /your card is saved/);
  assert.match(phraseAccord(calculer([{ prix: mensuel(), role: 'main' }], null, LE), { offresSuivantes: false }), /Course renews automatically: \$49 every month from Feb 28, 2026, until you cancel\.$/);
  assert.equal(phraseAccord(calculer([{ prix: prix({ amount_cents: 0 }), role: 'main' }], null, LE), { offresSuivantes: true }), '');
});
test('les périodes comptent depuis la première échéance', () => {
  const ancre = new Date('2026-01-31T00:00:00Z');
  assert.equal(ajouterIntervalle(ancre, 'month', 1).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(periodeSuivante(ancre, new Date('2026-02-28T00:00:00Z'), 'month', 1).toISOString().slice(0, 10), '2026-03-31');
});
test('un remboursement fait ailleurs vise la ligne du même montant, sinon se répartit au centime', () => {
  assert.deepEqual(repartir([{ sale_item_id: 'a', reste: 5000 }, { sale_item_id: 'b', reste: 1900 }], 1900), [{ sale_item_id: 'b', amount_cents: 1900 }]);
  const r = repartir([{ sale_item_id: 'a', reste: 5000 }, { sale_item_id: 'b', reste: 1999 }], 1000);
  assert.equal(r.reduce((s, p) => s + p.amount_cents, 0), 1000);
});

// ── En base ─────────────────────────────────────────────────────────────────────────────────────────────────
const mails: { to: string; subject: string; html: string; text: string }[] = [];
let stripeFaux: ((methode: string, chemin: string, corps: URLSearchParams, cle: string | null) => { statut?: number; corps: unknown }) | null = null;
globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
  const url = String(entree instanceof Request ? entree.url : entree);
  if (url.startsWith('https://api.resend.com/')) {
    const m = JSON.parse(String(init!.body)) as { to: string[]; subject: string; html: string; text: string };
    mails.push({ ...m, to: m.to[0] });
    return Response.json({ id: `mail_${randomUUID()}` });
  }
  if (url.startsWith('https://api.stripe.com/v1') && stripeFaux) {
    const h = new Headers(init?.headers);
    assert.equal(h.get('stripe-version'), '2024-06-20');
    const r = stripeFaux(init?.method ?? 'GET', url.slice(25), new URLSearchParams(String(init?.body ?? '')), h.get('idempotency-key'));
    return Response.json(r.corps, { status: r.statut ?? 200 });
  }
  throw new Error(`Unexpected request: ${url}`);
}) as typeof fetch;

interface Monde { tunnel: string; caisse: string; upsell: string; downsell: string; merci: string }
let compteur = 0;
async function offre(o: { nom?: string; grants?: object; limite?: number; kind?: string } = {}): Promise<string> {
  return (await one<{ id: string }>(`insert into offers (name, grants, sales_limit, kind) values ($1, $2::text::jsonb, $3, $4) returning id`, [o.nom ?? 'Offer', JSON.stringify(o.grants ?? {}), o.limite ?? null, o.kind ?? 'digital']))!.id;
}
async function prixDe(offerId: string, o: Partial<PrixVente> = {}): Promise<string> {
  const p = prix(o);
  return (await one<{ id: string }>(`insert into prices (offer_id, label, type, amount_cents, currency, interval, interval_count, installments, trial_days, setup_fee_cents) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [offerId, p.label, p.type, p.amount_cents, p.currency, p.interval, p.interval_count, p.installments, p.trial_days, p.setup_fee_cents]))!.id;
}
async function tunnel(prixCaisse: string[], bumps: string[] = [], up?: string, down?: string): Promise<Monde> {
  const n = ++compteur;
  const f = (await one<{ id: string }>(`insert into funnels (name, slug) values ($1, $2) returning id`, [`Funnel ${n}`, `f${n}`]))!.id;
  const etape = async (kind: string, position: number) => (await one<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position) values ($1,$2,$2,$2,$3) returning id`, [f, kind, position]))!.id;
  const caisse = await etape('checkout', 1), upsell = await etape('upsell', 2), downsell = await etape('downsell', 3), merci = await etape('thankyou', 4);
  for (const [i, p] of prixCaisse.entries()) await q(`insert into step_prices (step_id, price_id, role, position) values ($1,$2,'main',$3)`, [caisse, p, i]);
  for (const [i, p] of bumps.entries()) await q(`insert into step_prices (step_id, price_id, role, position) values ($1,$2,'bump',$3)`, [caisse, p, i]);
  if (up) await q(`insert into step_prices (step_id, price_id, role) values ($1,$2,'main')`, [upsell, up]);
  if (down) await q(`insert into step_prices (step_id, price_id, role) values ($1,$2,'main')`, [downsell, down]);
  if (!up) await q(`update funnel_steps set published = false where id = $1`, [upsell]);
  if (!down) await q(`update funnel_steps set published = false where id = $1`, [downsell]);
  return { tunnel: f, caisse, upsell, downsell, merci };
}
const cle = () => (randomUUID() + randomUUID()).replace(/-/g, '').slice(0, 43);
const VISITEUR: Visiteur = { contact: null, affilieId: null, touch: null, avant: null };
const bon = (m: Monde, prixId: string, total: number, o: Partial<Commande> = {}): Commande => ({ etapeId: m.caisse, cle: cle(), prixId, bumps: [], code: null, total, email: `buyer${++compteur}@example.com`, prenom: 'Ada', nom: 'Example', adresse: null, carteEssai: 'ok', ...o });
async function acheter(c: Commande, v: Visiteur = VISITEUR): Promise<{ caisse: Caisse; url: string }> {
  const r = await passerCommande(c, v);
  assert.ok(r.ok, r.ok ? '' : r.erreur);
  return { caisse: (await caisseParJeton(r.jeton))!, url: r.url };
}
const evenements = async (type: string, saleId: string) => (await q<{ data: Record<string, unknown> }>(`select data from events where type = $1 and data->>'sale_id' = $2 order by id`, [type, saleId])).map((e) => e.data);
const debits = (saleId: string) => q<{ id: string; amount_cents: number; refunded_cents: number; status: string; kind: string; provider_ref: string }>(`select id, amount_cents, refunded_cents, status, kind, provider_ref from charges where sale_id = $1 order by at`, [saleId]);
const cours = async (titre: string) => (await one<{ id: string }>(`insert into products (slug, title) values ($1, $2) returning id`, [`c-${++compteur}`, titre]))!.id;
async function ouvert(email: string, coursId: string): Promise<boolean> {
  return Boolean(await one(`select 1 from orders o join order_items i on i.order_uuid = o.uuid and i.is_fulfillable where o.email = $1 and i.product_uuid = $2 and o.provider = 'studio'`, [email, `formation:${coursId}`]));
}

test('achat avec bump : une vente, deux lignes, un débit, l\'accès, les événements, un seul reçu', async () => {
  const c1 = await cours('Writing course');
  const [tag] = await q<{ id: string }>(`insert into tags (name) values ('Buyer') returning id`);
  const principale = await prixDe(await offre({ nom: 'Writing course', grants: { courses: [c1], tags: [tag.id] } }));
  const bump = await prixDe(await offre({ nom: 'Templates', grants: { files: [{ name: 'Templates', url: 'https://files.example.com/t.zip' }] } }), { amount_cents: 1900 });
  const m = await tunnel([principale], [bump]);
  const commande = bon(m, principale, 11900, { bumps: [bump] });
  const { caisse, url } = await acheter(commande);
  assert.match(url, /\/thankyou$/);
  const lignes = await q<{ role: string; status: string; access_active: boolean }>(`select role, status, access_active from sale_items where sale_id = $1 order by position`, [caisse.sale_id]);
  assert.deepEqual([...lignes], [{ role: 'main', status: 'paid', access_active: true }, { role: 'bump', status: 'paid', access_active: true }]);
  const d = await debits(caisse.sale_id);
  assert.deepEqual(d.map((x) => [x.amount_cents, x.kind, x.status]), [[11900, 'initial', 'succeeded']]);
  assert.deepEqual((await lignesDuDebit(d[0].id)).map((l) => l.amount_cents), [10000, 1900]);
  assert.ok(await ouvert(commande.email, c1));
  assert.ok(await one(`select 1 from contact_tags where contact_id = $1 and tag_id = $2`, [caisse.contact_id, tag.id]));
  assert.equal((await evenements('sale.paid', caisse.sale_id))[0].amount_cents, 11900);
  assert.equal((await evenements('offer.purchased', caisse.sale_id)).length, 2);
  assert.equal((await evenements('charge.succeeded', caisse.sale_id)).length, 1);
  assert.equal((await one<{ email_status: string }>(`select email_status from contacts where id = $1`, [caisse.contact_id]))!.email_status, 'active');
  mails.length = 0;
  await envoyerRecu(caisse.sale_id); await envoyerRecu(caisse.sale_id);
  assert.equal(mails.length, 1);
  assert.match(mails[0].text, /Writing course: \$100/);
  assert.match(mails[0].text, /Templates: \$19/);
  assert.match(mails[0].text, /Total paid: \$119/);
  assert.match(mails[0].html, /\/connexion\/lien\?t=/);
  assert.match(mails[0].html, /files\.example\.com\/t\.zip/);

  // Le même formulaire renvoyé retombe sur la même vente.
  const encore = await acheter(commande);
  assert.equal(encore.caisse.sale_id, caisse.sale_id);
  assert.equal((await debits(caisse.sale_id)).length, 1);
});

test('double envoi simultané du même formulaire : un seul débit', async () => {
  const p = await prixDe(await offre());
  const m = await tunnel([p]);
  const commande = bon(m, p, 10000);
  const [a, b] = await Promise.all([passerCommande(commande, VISITEUR), passerCommande(commande, VISITEUR)]);
  assert.ok(a.ok && b.ok);
  assert.equal(a.ok && a.jeton, b.ok && b.jeton);
  const { sale_id } = (await caisseParJeton(a.ok ? a.jeton : ''))!;
  assert.equal((await debits(sale_id)).length, 1);
  assert.equal((await evenements('sale.paid', sale_id)).length, 1);
});

test('le prix, les bumps et le total viennent de la base', async () => {
  const p = await prixDe(await offre());
  const ailleurs = await prixDe(await offre(), { amount_cents: 100 });
  const m = await tunnel([p]);
  const refuse = async (o: Partial<Commande>, prixId = p, total = 10000) => { const r = await passerCommande(bon(m, prixId, total, o), VISITEUR); assert.ok(!r.ok); return r.erreur; };
  assert.match(await refuse({}, ailleurs, 100), /changed/);
  assert.match(await refuse({ bumps: [ailleurs] }), /changed/);
  assert.match(await refuse({}, p, 1), /total is now \$100/);
  assert.match(await refuse({ code: 'NOPE' }), /isn’t valid/);
});

test('carte refusée : rien n\'est donné, la saisie resservira sur la même vente', async () => {
  const c1 = await cours('Refused course');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }));
  const m = await tunnel([p]);
  const commande = bon(m, p, 10000, { carteEssai: 'refus' });
  const r = await passerCommande(commande, VISITEUR);
  assert.ok(!r.ok && r.champ === 'carte' && /declined/.test(r.erreur));
  assert.equal(await ouvert(commande.email, c1), false);
  const { caisse } = await acheter({ ...commande, carteEssai: 'ok' });
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.status).sort(), ['failed', 'succeeded']);
  assert.equal((await evenements('charge.failed', caisse.sale_id)).length, 1);
  assert.equal((await q(`select 1 from sale_items where sale_id = $1`, [caisse.sale_id])).length, 1);
});

test('un coupon compte une fois par vente payée et s\'arrête à sa limite', async () => {
  const p = await prixDe(await offre());
  const m = await tunnel([p]);
  await q(`insert into coupons (code, kind, value, max_uses) values ('ONCE', 'percent', 25, 1)`);
  const refuse = await passerCommande(bon(m, p, 7500, { code: 'once', carteEssai: 'refus' }), VISITEUR);
  assert.ok(!refuse.ok);
  const used = async () => (await one<{ used: number }>(`select used from coupons where code = 'ONCE'`))!.used;
  assert.equal(await used(), 0);
  const deux = await Promise.all([passerCommande(bon(m, p, 7500, { code: 'once' }), VISITEUR), passerCommande(bon(m, p, 7500, { code: 'once' }), VISITEUR)]);
  assert.equal(deux.filter((r) => r.ok).length, 1);
  assert.equal(await used(), 1);
  const perdu = deux.find((r) => !r.ok);
  assert.ok(perdu && !perdu.ok && /used up/.test(perdu.erreur));
});

test('places limitées : deux achats simultanés ne prennent pas la même, un remboursement la rend', async () => {
  const p = await prixDe(await offre({ nom: 'Seat', limite: 1 }));
  const m = await tunnel([p]);
  const deux = await Promise.all([1, 2].map(() => passerCommande(bon(m, p, 10000), VISITEUR)));
  const gagne = deux.find((r) => r.ok), perdu = deux.find((r) => !r.ok);
  assert.ok(gagne?.ok && perdu && !perdu.ok && /sold out/.test(perdu.erreur));
  const vente = (await caisseParJeton(gagne.jeton))!.sale_id;
  const [d] = await debits(vente);
  const [l] = await q<{ id: string }>(`select id from sale_items where sale_id = $1`, [vente]);
  await rembourser(d.id, [{ sale_item_id: l.id, amount_cents: 10000 }], null, null);
  assert.ok((await passerCommande(bon(m, p, 10000), VISITEUR)).ok);
  // Une limite de zéro : épuisée avant la première vente.
  const vide = await prixDe(await offre({ nom: 'Gone', limite: 0 })), rien = await passerCommande(bon(await tunnel([vide]), vide, 10000), VISITEUR);
  assert.ok(!rien.ok && /sold out/.test(rien.erreur));
});

// ── L'offre en un clic ──────────────────────────────────────────────────────────────────────────────────────
test('un deuxième bon de commande, placé après l\'offre en plus : ni adresse de livraison, ni carte gardée pour elle', async () => {
  const cours = await prixDe(await offre({ nom: 'Photo course' })), tirage = await prixDe(await offre({ nom: 'Print', kind: 'physical' }));
  const m = await tunnel([cours], [], tirage);
  const second = (await one<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position) values ($1, 'checkout', 'Second order form', 'second', 5) returning id`, [m.tunnel]))!.id;
  await q(`insert into step_prices (step_id, price_id, role) values ($1, $2, 'main')`, [second, cours]);
  const accord = async (caisse: Caisse) => (await one<{ agreement: string | null }>(`select agreement from checkouts where id = $1`, [caisse.id]))!.agreement ?? '';
  // Le premier mène au tirage : il faut savoir où l'envoyer.
  const sans = await passerCommande(bon(m, cours, 10000), VISITEUR);
  assert.equal(!sans.ok && sans.champ, 'line1');
  const adresse = { line1: '1 Main Street', line2: '', city: 'Austin', state: 'TX', zip: '78701', country: 'US' };
  assert.match(await accord((await acheter(bon(m, cours, 10000, { adresse }))).caisse), /card is saved/);
  // Personne ne revient en arrière : du second, on ne rencontre plus le tirage.
  const { caisse } = await acheter(bon({ ...m, caisse: second }, cours, 10000));
  assert.equal(await accord(caisse), '');
  // Le même tirage proposé après le second : c'est le premier qui ne le rencontre plus.
  await q(`update funnel_steps set position = 6 where id = $1`, [m.upsell]);
  assert.equal(await accord((await acheter(bon(m, cours, 10000))).caisse), '');
  const autre = await passerCommande(bon({ ...m, caisse: second }, cours, 10000), VISITEUR);
  assert.equal(!autre.ok && autre.champ, 'line1');
  // Une réponse à une offre peut mener plus loin que le bon suivant : le premier le rencontre de nouveau.
  await q(`insert into step_prices (step_id, price_id, role) values ($1, $2, 'main')`, [m.downsell, cours]);
  await q(`update funnel_steps set published = true, settings = jsonb_build_object('no_step', $2::text) where id = $1`, [m.downsell, m.upsell]);
  const loin = await passerCommande(bon(m, cours, 10000), VISITEUR);
  assert.equal(!loin.ok && loin.champ, 'line1');
});

test('une offre fermée ramène au bon de commande qui y mène, pas au premier du tunnel', async () => {
  const cours = await prixDe(await offre()), m = await tunnel([cours], [], cours);
  const second = (await one<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position) values ($1, 'checkout', 'Second order form', 'second', 5) returning id`, [m.tunnel]))!.id;
  const offre2 = (await one<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position) values ($1, 'upsell', 'Second offer', 'second-offer', 6) returning id`, [m.tunnel]))!.id;
  assert.equal((await bonAvant(m.upsell))!.id, m.caisse);
  assert.equal((await bonAvant(m.merci))!.id, m.caisse);
  assert.match((await bonAvant(offre2))!.chemin, /\/second$/);
  // Hors ligne, il ne se propose pas : un autre bon de commande publié passe devant.
  await q(`update funnel_steps set published = false where id = $1`, [second]);
  assert.equal((await bonAvant(offre2))!.id, m.caisse);
});

test('upsell : un double clic, un rechargement et un retour arrière ne débitent qu\'une fois', async () => {
  const p = await prixDe(await offre()), u = await prixDe(await offre({ nom: 'Coaching' }), { amount_cents: 29700 }), dn = await prixDe(await offre({ nom: 'Lite' }), { amount_cents: 9700 });
  const m = await tunnel([p], [], u, dn);
  const { caisse, url } = await acheter(bon(m, p, 10000));
  assert.match(url, /\/upsell$/);
  const clic = () => accepterOffre(m.upsell, caisse, { prixId: u, montantVu: 29700 });
  const [a, b] = await Promise.all([clic(), clic()]);
  const encore = await clic();
  for (const r of [a, b, encore]) assert.ok(r.ok && /\/thankyou$/.test(r.url));
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => [d.amount_cents, d.kind]), [[10000, 'initial'], [29700, 'upsell']]);
  assert.equal((await evenements('upsell.accepted', caisse.sale_id)).length, 1);
  assert.equal((await evenements('sale.paid', caisse.sale_id)).length, 1);
  // Un « non » après coup ne change rien à l'achat.
  await refuserOffre(m.upsell, caisse);
  assert.equal((await evenements('upsell.declined', caisse.sale_id)).length, 0);
  mails.length = 0;
  await envoyerRecu(caisse.sale_id);
  assert.equal(mails.length, 1);
  assert.match(mails[0].text, /Coaching: \$297/);
  assert.match(mails[0].text, /Total paid: \$397/);
});
test('refuser mène au downsell et se note une fois ; le prix vu doit être le bon', async () => {
  const p = await prixDe(await offre()), u = await prixDe(await offre(), { amount_cents: 29700 }), dn = await prixDe(await offre(), { amount_cents: 9700 });
  const m = await tunnel([p], [], u, dn);
  const { caisse } = await acheter(bon(m, p, 10000));
  const faux = await accepterOffre(m.upsell, caisse, { prixId: u, montantVu: 1 });
  assert.ok(!faux.ok && /price is now \$297/.test(faux.erreur));
  const autre = await accepterOffre(m.upsell, caisse, { prixId: p, montantVu: 10000 });
  assert.ok(!autre.ok);
  for (let i = 0; i < 2; i++) { const r = await refuserOffre(m.upsell, caisse); assert.ok(r.ok && /\/downsell$/.test(r.url)); }
  assert.equal((await evenements('upsell.declined', caisse.sale_id)).length, 1);
  const r = await accepterOffre(m.downsell, caisse, { prixId: dn, montantVu: 9700 });
  assert.ok(r.ok);
  assert.equal((await one<{ role: string }>(`select role from sale_items where sale_id = $1 and price_id = $2`, [caisse.sale_id, dn]))!.role, 'downsell');
});
test('le un-clic se ferme : délai passé, autre tunnel, sans passage en caisse', async () => {
  const p = await prixDe(await offre()), u = await prixDe(await offre());
  const m = await tunnel([p], [], u), autre = await tunnel([p], [], u);
  const { caisse } = await acheter(bon(m, p, 10000));
  const essais = [accepterOffre(autre.upsell, caisse, { prixId: u, montantVu: 10000 }), accepterOffre(m.upsell, null, { prixId: u, montantVu: 10000 }),
    accepterOffre(m.upsell, { ...caisse, one_click_until: new Date(Date.now() - 1000).toISOString() }, { prixId: u, montantVu: 10000 })];
  for (const r of await Promise.all(essais)) assert.ok(!r.ok && /Go back to the order form/.test(r.erreur));
  assert.equal((await debits(caisse.sale_id)).length, 1);
});
test('première commande gratuite, sans carte : l\'offre suivante passe par la page de carte', async () => {
  const p = await prixDe(await offre(), { amount_cents: 0 }), u = await prixDe(await offre());
  const m = await tunnel([p], [], u);
  const { caisse } = await acheter(bon(m, p, 0, { carteEssai: undefined }));
  const r = await accepterOffre(m.upsell, caisse, { prixId: u, montantVu: 10000 });
  assert.ok(r.ok && r.url.startsWith('/paiement/carte?ligne='));
  const ligne = r.url.split('=')[1];
  assert.ok(!(await payerLigneEssai(ligne, caisse, 'refus')).ok);
  assert.ok((await payerLigneEssai(ligne, caisse, 'ok')).ok);
  assert.ok((await payerLigneEssai(ligne, caisse, 'ok')).ok);
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.amount_cents), [10000]);
});

test('une commande gratuite n\'abonne que le contact qu\'elle a fait naître', async () => {
  const etat = async (email: string) => (await one<{ email_status: string }>(`select email_status from contacts where email = $1`, [email]))!.email_status;
  const gratuit = await prixDe(await offre(), { amount_cents: 0 }), payant = await prixDe(await offre());
  const m = await tunnel([gratuit]), cher = await tunnel([payant]);
  const libre = (email: string) => acheter(bon(m, gratuit, 0, { email, carteEssai: undefined }));
  await libre('free-new@example.com');
  assert.equal(await etat('free-new@example.com'), 'active');
  // Né d'une commande dont la carte a été refusée, deux fois sur le même formulaire : c'est toujours lui.
  const refusee = bon(cher, payant, 10000, { email: 'free-later@example.com', carteEssai: 'refus' });
  for (let i = 0; i < 2; i++) assert.equal((await passerCommande(refusee, VISITEUR)).ok, false);
  assert.equal(await etat('free-later@example.com'), 'unconfirmed');
  await libre('free-later@example.com');
  assert.equal(await etat('free-later@example.com'), 'active');
  // Venu d'un fichier, sans accord clair : n'importe qui peut taper son adresse ; une carte, elle, vaut confirmation.
  await importerContacts('Email,Status\nfree-import@example.com,Pending\nfree-odd@example.com,Archived', {});
  await libre('free-import@example.com'); await libre('free-odd@example.com');
  assert.deepEqual([await etat('free-import@example.com'), await etat('free-odd@example.com')], ['unconfirmed', 'unconfirmed']);
  const { caisse } = await acheter(bon(cher, payant, 10000, { email: 'free-import@example.com' }));
  assert.equal(await etat('free-import@example.com'), 'active');
  // Effacée, elle ne laisse ni le nom qu'elle avait tapé ni son adresse de livraison : le pays seul reste sur la commande.
  await q(`update sales set shipping = '{"line1":"1 Example Street","city":"Paris","zip":"75001","country":"FR"}' where id = $1`, [caisse.sale_id]);
  await effacerContact(caisse.contact_id);
  assert.deepEqual([...await q(`select distinct buyer from checkouts where contact_id = $1`, [caisse.contact_id])], [{ buyer: null }]);
  assert.deepEqual((await one<{ shipping: unknown }>(`select shipping from sales where id = $1`, [caisse.sale_id]))!.shipping, { country: 'FR' });
});

// ── Remboursements et accès ─────────────────────────────────────────────────────────────────────────────────
test('remboursement partiel puis total : l\'accès se ferme à la fin, sauf s\'il vient aussi d\'un autre achat', async () => {
  const c1 = await cours('Shared course'), c2 = await cours('Only here');
  const p = await prixDe(await offre({ grants: { courses: [c1, c2] } })), autre = await prixDe(await offre({ grants: { courses: [c1] } }));
  const m = await tunnel([p]), m2 = await tunnel([autre]);
  const commande = bon(m, p, 10000);
  const { caisse } = await acheter(commande);
  await acheter(bon(m2, autre, 10000, { email: commande.email }));
  const [d] = await debits(caisse.sale_id);
  const [l] = await q<{ id: string }>(`select id from sale_items where sale_id = $1`, [caisse.sale_id]);
  await rembourser(d.id, [{ sale_item_id: l.id, amount_cents: 4000 }], 'Goodwill', null);
  assert.ok(await ouvert(commande.email, c2));
  assert.equal((await one<{ status: string }>(`select status from sales where id = $1`, [caisse.sale_id]))!.status, 'partially_refunded');
  await assert.rejects(rembourser(d.id, [{ sale_item_id: l.id, amount_cents: 6001 }], null, null), /more than what’s left/);
  await rembourser(d.id, [{ sale_item_id: l.id, amount_cents: 6000 }], null, null);
  assert.deepEqual((await debits(caisse.sale_id)).map((x) => [x.refunded_cents, x.status]), [[10000, 'refunded']]);
  assert.equal(await ouvert(commande.email, c2), false);
  assert.equal(await ouvert(commande.email, c1), true);
  assert.deepEqual((await evenements('charge.refunded', caisse.sale_id)).map((e) => e.amount_cents), [4000, 6000]);
  const retires = await q<{ data: { title: string } }>(`select data from events where type = 'course.access_revoked' and contact_id = $1`, [caisse.contact_id]);
  assert.deepEqual(retires.map((e) => e.data.title), ['Only here']);
});

// ── Abonnements tenus par le studio ─────────────────────────────────────────────────────────────────────────
const avancer = (id: string) => q(`update subscriptions set current_period_end = now() - interval '1 minute', next_retry_at = case when next_retry_at is null then null else now() - interval '1 minute' end where id = $1`, [id]);
const aboDe = async (saleId: string) => (await one<{ id: string }>(`select id from subscriptions where sale_id = $1`, [saleId]))!.id;

test('essai gratuit puis renouvellements : la remise au premier paiement, une échéance ne se paie pas deux fois', async () => {
  const p = await prixDe(await offre(), { type: 'subscription', interval: 'month', amount_cents: 4900, trial_days: 7, setup_fee_cents: 500 });
  await q(`insert into coupons (code, kind, value, recurring) values ('HALF', 'percent', 50, false)`);
  const m = await tunnel([p]);
  const { caisse } = await acheter(bon(m, p, 500, { code: 'HALF' }));
  const id = await aboDe(caisse.sale_id);
  assert.equal((await lireAbonnement(id))!.status, 'trialing');
  await renouveler(id);
  assert.equal((await debits(caisse.sale_id)).length, 1);
  await avancer(id);
  await Promise.all([renouveler(id), renouveler(id)]);
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => [d.amount_cents, d.kind]), [[500, 'initial'], [2450, 'renewal']]);
  await avancer(id); await renouveler(id);
  const d = await debits(caisse.sale_id);
  assert.equal(d[2].amount_cents, 4900);
  assert.deepEqual((await lignesDuDebit(d[2].id)).map((l) => l.amount_cents), [4900]);
  assert.equal((await q(`select 1 from events where type = 'subscription.renewed' and data->>'subscription_id' = $1`, [id])).length, 2);
});
test('plusieurs fois : s\'arrête après le dernier paiement et garde l\'accès', async () => {
  const c1 = await cours('Plan course');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }), { type: 'payment_plan', interval: 'month', installments: 3, amount_cents: 9700 });
  const m = await tunnel([p]);
  const commande = bon(m, p, 9700);
  const { caisse } = await acheter(commande);
  const id = await aboDe(caisse.sale_id);
  for (let i = 0; i < 4; i++) { await avancer(id); await renouveler(id); }
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.kind), ['initial', 'installment', 'installment']);
  const a = (await lireAbonnement(id))!;
  assert.deepEqual([a.status, a.installments_paid], ['completed', 3]);
  assert.ok(await ouvert(commande.email, c1));
});
test('paiement refusé au renouvellement : e-mails, reprises, nouvelle carte ; sans elle, l\'accès se ferme', async () => {
  const c1 = await cours('Club');
  const p = await prixDe(await offre({ nom: 'Club', grants: { courses: [c1] } }), { type: 'subscription', interval: 'month', amount_cents: 4900 });
  const m = await tunnel([p]);
  const sauve = bon(m, p, 4900, { carteEssai: 'renouvellement' });
  const { caisse } = await acheter(sauve);
  const id = await aboDe(caisse.sale_id);
  mails.length = 0;
  await avancer(id); await renouveler(id);
  assert.equal((await lireAbonnement(id))!.status, 'past_due');
  assert.ok(await ouvert(sauve.email, c1));
  assert.equal(mails.length, 1);
  assert.match(mails[0].html, /\/paiement\/abonnement\?t=/);
  await changerCarteEssai((await lireAbonnement(id))!, 'ok');
  assert.equal((await lireAbonnement(id))!.status, 'active');

  const perdu = bon(m, p, 4900, { carteEssai: 'renouvellement' });
  const { caisse: k2 } = await acheter(perdu);
  const id2 = await aboDe(k2.sale_id);
  for (let i = 0; i < 5; i++) { await avancer(id2); await renouveler(id2); }
  assert.equal((await lireAbonnement(id2))!.status, 'canceled');
  assert.equal(await ouvert(perdu.email, c1), false);
  assert.equal((await q(`select 1 from events where type = 'subscription.canceled' and data->>'subscription_id' = $1`, [id2])).length, 1);
});
test('effacer un client : pas tant qu\'il paie un abonnement ; ensuite, son accès finit à la date prévue, sans membre fantôme', async () => {
  const c1 = await cours('Members only');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }), { type: 'subscription', interval: 'month', amount_cents: 4900 });
  const commande = bon(await tunnel([p]), p, 4900);
  const { caisse } = await acheter(commande);
  const id = await aboDe(caisse.sale_id);
  assert.equal(await effacerContact(caisse.contact_id), false);
  assert.equal((await one<{ email: string }>(`select email from contacts where id = $1`, [caisse.contact_id]))!.email, commande.email);
  await resilierAbonnement(id, 'periode');
  assert.equal(await effacerContact(caisse.contact_id), true);
  // Elle se cherche sous le nom que les écrans lui donnent.
  assert.ok((await chercherAbonnements({ texte: 'Deleted contact' })).some((a) => a.id === id));
  assert.ok((await chercherVentes({ texte: 'deleted contact' }, 'UTC', 1)).some((v) => v.id === caisse.sale_id));
  assert.ok(await ouvert(commande.email, c1));
  await avancer(id); await renouveler(id);
  assert.deepEqual([(await lireAbonnement(id))!.status, (await debits(caisse.sale_id)).length, await ouvert(commande.email, c1)], ['canceled', 1, false]);
  assert.equal(await one(`select 1 from users where email like 'deleted-%'`), null);
});
test('résilier : en fin de période l\'accès court encore, tout de suite il se ferme', async () => {
  const c1 = await cours('Member area');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }), { type: 'subscription', interval: 'month', amount_cents: 4900 });
  const m = await tunnel([p]);
  const a = bon(m, p, 4900), b = bon(m, p, 4900);
  const ia = await aboDe((await acheter(a)).caisse.sale_id), ib = await aboDe((await acheter(b)).caisse.sale_id);
  await resilierAbonnement(ia, 'periode');
  assert.equal((await lireAbonnement(ia))!.status, 'canceling');
  assert.ok(await ouvert(a.email, c1));
  await avancer(ia); await renouveler(ia);
  assert.equal((await lireAbonnement(ia))!.status, 'canceled');
  assert.equal(await ouvert(a.email, c1), false);
  await resilierAbonnement(ib, 'maintenant');
  assert.equal(await ouvert(b.email, c1), false);
  await assert.rejects(resilierAbonnement(ib, 'maintenant'), /already ended/);
});

// ── Hors développement ──────────────────────────────────────────────────────────────────────────────────────
test('hors développement, un inconnu ne peut rien acheter en mode d\'essai', async () => {
  const c1 = await cours('Real course');
  const p = await prixDe(await offre({ grants: { courses: [c1] } })), u = await prixDe(await offre());
  const m = await tunnel([p], [], u);
  const { caisse } = await acheter(bon(m, p, 10000));
  const env = process.env as Record<string, string | undefined>, avant = env.NODE_ENV;
  env.NODE_ENV = 'production';
  try {
    const commande = bon(m, p, 10000);
    const r = await passerCommande(commande, VISITEUR);
    assert.ok(!r.ok && /isn’t taking orders yet/.test(r.erreur));
    assert.equal(await one(`select 1 from contacts where email = $1`, [commande.email]), null);
    const up = await accepterOffre(m.upsell, caisse, { prixId: u, montantVu: 10000 });
    assert.ok(!up.ok);
    // Une clé de test chez Stripe accepte la carte 4242 de n'importe qui : même règle.
    await ecrireReglagesVentes({ fournisseur: 'stripe', devise: 'USD', un_clic_minutes: 60 });
    env.STRIPE_SECRET_KEY = 'sk_test_essai';
    const s = await passerCommande(bon(m, p, 10000), VISITEUR);
    assert.ok(!s.ok && /isn’t taking orders yet/.test(s.erreur));
  } finally {
    env.NODE_ENV = avant;
    delete env.STRIPE_SECRET_KEY;
    await ecrireReglagesVentes({ fournisseur: 'test', devise: 'USD', un_clic_minutes: 60 });
  }
  assert.equal(await one(`select 1 from sale_items i join sales s on s.id = i.sale_id where i.price_id = $1 and s.id <> $2`, [p, caisse.sale_id]), null);
});

// ── Stripe, avec un faux serveur ────────────────────────────────────────────────────────────────────────────
type Objet = Record<string, unknown>;
class FauxStripe {
  sessions = new Map<string, Objet>(); abonnements = new Map<string, Objet>(); factures: Objet[] = []; remboursements: Objet[] = []; intentions: Objet[] = [];
  vus = new Map<string, unknown>(); journal: { methode: string; chemin: string; corps: Record<string, string>; cle: string | null }[] = [];
  refuser: 'authentification' | 'refus' | null = null;
  id(p: string) { return `${p}_${'x'.repeat(10)}${++compteur}`; }
  repondre = (methode: string, chemin: string, corps: URLSearchParams, idem: string | null): { statut?: number; corps: unknown } => {
    const c = Object.fromEntries(corps); this.journal.push({ methode, chemin, corps: c, cle: idem });
    if (idem && this.vus.has(idem)) return { corps: this.vus.get(idem) };
    const garder = (x: unknown) => { if (idem) this.vus.set(idem, x); return { corps: x }; };
    const [route, requete] = chemin.split('?'); const p = route.split('/').filter(Boolean); const params = new URLSearchParams(requete);
    if (methode === 'POST' && route === '/checkout/sessions') {
      assert.ok(idem);
      const id = this.id('cs_test');
      let total = 0;
      for (let i = 0; c[`line_items[${i}][quantity]`]; i++) total += Number(c[`line_items[${i}][price_data][unit_amount]`]);
      const s = { id, url: `https://checkout.stripe.com/c/${id}`, status: 'open', mode: c.mode, payment_status: 'unpaid', livemode: false, customer: c.customer ?? null, total, meta: { sale: c['metadata[sale]'], ...(c['metadata[line]'] ? { line: c['metadata[line]'] } : {}) }, devise: c['line_items[0][price_data][currency]'] };
      this.sessions.set(id, s); return garder(s);
    }
    if (p[0] === 'checkout') {
      const s = this.sessions.get(p[2])!;
      if (p[3] === 'expire') { if (s.status !== 'open') return { statut: 400, corps: { error: { type: 'invalid_request_error' } } }; s.status = 'expired'; }
      return { corps: s };
    }
    if (methode === 'POST' && route === '/payment_intents') {
      assert.ok(idem); assert.equal(c.off_session, 'true');
      const id = this.id('pi');
      if (this.refuser) return { statut: 402, corps: { error: this.refuser === 'refus' ? { code: 'card_declined', decline_code: 'insufficient_funds', payment_intent: { id } } : { code: 'authentication_required', payment_intent: { id } } } };
      const pi = { id, status: 'succeeded', amount_received: Number(c.amount), metadata: { line: c['metadata[line]'] } };
      this.intentions.push(pi); return garder(pi);
    }
    if (p[0] === 'payment_intents') return { corps: p[1] ? { id: p[1], status: 'canceled' } : { data: this.intentions } };
    if (p[0] === 'customers') return { corps: { id: p[1] } };
    if (p[0] === 'products') return { corps: { id: this.id('prod') } };
    if (methode === 'POST' && route === '/subscriptions') {
      const s = { id: this.id('sub'), status: c.trial_end ? 'trialing' : 'active', cancel_at: c.cancel_at ? Number(c.cancel_at) : null, cancel_at_period_end: false, current_period_end: Number(c.trial_end ?? c.billing_cycle_anchor), corps: c };
      this.abonnements.set(s.id, s); return garder(s);
    }
    if (p[0] === 'subscriptions') {
      const s = this.abonnements.get(p[1])!;
      if (methode === 'DELETE') s.status = 'canceled';
      if (methode === 'POST' && c.cancel_at_period_end) s.cancel_at_period_end = true;
      return { corps: s };
    }
    if (p[0] === 'invoiceitems') return { corps: { id: this.id('ii') } };
    if (p[0] === 'invoices') return { corps: { data: this.factures.filter((f) => f.subscription === params.get('subscription')) } };
    if (methode === 'POST' && route === '/refunds') { const r = { id: this.id('re'), status: 'succeeded', amount: Number(c.amount), payment_intent: c.payment_intent, metadata: { refund: c['metadata[refund]'] } }; this.remboursements.push(r); return garder(r); }
    if (p[0] === 'refunds') return { corps: { data: this.remboursements.filter((r) => r.payment_intent === params.get('payment_intent')) } };
    if (p[0] === 'disputes') return { corps: this.litiges.get(p[1]) };
    throw new Error(`Faux Stripe : ${methode} ${chemin}`);
  };
  litiges = new Map<string, Objet>();
  payer(id: string) {
    const s = this.sessions.get(id)!;
    s.status = 'complete'; s.customer ??= this.id('cus');
    if (s.mode === 'payment') { s.payment_status = 'paid'; s.payment_intent = { id: this.id('pi'), status: 'succeeded', amount_received: s.total, currency: s.devise, payment_method: this.id('pm') }; }
    else s.setup_intent = { id: this.id('seti'), status: 'succeeded', payment_method: this.id('pm') };
    return s;
  }
  facture(sub: string, montant: number, o: Objet = {}) {
    const f = { id: this.id('in'), subscription: sub, status: 'paid', billing_reason: 'subscription_cycle', amount_paid: montant, amount_due: montant, currency: 'usd', payment_intent: { id: this.id('pi') }, attempted: true, attempt_count: 1, created: Math.floor(Date.now() / 1000), status_transitions: { paid_at: Math.ceil(Date.now() / 1000) + 1 }, ...o };
    this.factures.push(f); return f;
  }
  ecritures = (route: string) => this.journal.filter((j) => j.methode === 'POST' && j.chemin === route);
}
const SECRET = 'whsec_essai';
async function avecStripe(fn: (s: FauxStripe) => Promise<void>): Promise<void> {
  const s = new FauxStripe();
  stripeFaux = s.repondre;
  process.env.STRIPE_SECRET_KEY = 'sk_test_essai'; process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  await ecrireReglagesVentes({ fournisseur: 'stripe', devise: 'USD', un_clic_minutes: 60 });
  try { await fn(s); } finally {
    stripeFaux = null; delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_WEBHOOK_SECRET;
    await ecrireReglagesVentes({ fournisseur: 'test', devise: 'USD', un_clic_minutes: 60 });
  }
}
let ev = 0;
async function evenement(type: string, objet: Objet, id = `evt_${++ev}`) {
  const corps = JSON.stringify({ id, type, data: { object: objet } }), ts = String(Math.floor(Date.now() / 1000));
  return recevoirStripeVentes(corps, `t=${ts},v1=${createHmac('sha256', SECRET).update(`${ts}.${corps}`).digest('hex')}`);
}
const sessionDe = (url: string) => url.split('/').at(-1)!;

test('Stripe : lignes exactes, carte gardée, retour et webhook ensemble ne livrent qu\'une fois', () => avecStripe(async (s) => {
  const c1 = await cours('Stripe course');
  const p = await prixDe(await offre({ nom: 'Main', grants: { courses: [c1] } })), b = await prixDe(await offre({ nom: 'Bump' }), { amount_cents: 1900 }), u = await prixDe(await offre({ nom: 'Up' }), { amount_cents: 29700 });
  const m = await tunnel([p], [b], u);
  const commande = bon(m, p, 11900, { bumps: [b], carteEssai: undefined });
  const { caisse, url } = await acheter(commande);
  assert.match(url, /^https:\/\/checkout\.stripe\.com\//);
  const [envoi] = s.ecritures('/checkout/sessions');
  assert.equal(envoi.corps['line_items[0][price_data][unit_amount]'], '10000');
  assert.equal(envoi.corps['line_items[1][price_data][unit_amount]'], '1900');
  assert.equal(envoi.corps['payment_intent_data[setup_future_usage]'], 'off_session');
  assert.equal(envoi.corps.customer_creation, 'always');
  assert.match(envoi.corps['custom_text[submit][message]'], /your card is saved/);
  // Un double clic rouvre la même page.
  assert.equal((await acheter(commande)).url, url);
  assert.equal(await ouvert(commande.email, c1), false);
  const id = sessionDe(url);
  assert.equal((await finaliserSession(id)).etat, 'ouverte');
  const objet = s.payer(id);
  const [retour] = await Promise.all([finaliserSession(id), evenement('checkout.session.completed', objet, 'evt_a'), evenement('checkout.session.completed', objet, 'evt_b')]);
  assert.equal(retour.etat, 'payee');
  assert.deepEqual((await evenement('checkout.session.completed', objet, 'evt_a'))!.corps, { recu: true, doublon: true });
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.amount_cents), [11900]);
  assert.equal((await evenements('sale.paid', caisse.sale_id)).length, 1);
  assert.ok(await ouvert(commande.email, c1));
  assert.equal((await one<{ test: boolean }>(`select test from sales where id = $1`, [caisse.sale_id]))!.test, true);

  // L'upsell en un clic, avec la carte gardée.
  const k = (await one<{ customer_ref: string; payment_method_ref: string }>(`select customer_ref, payment_method_ref from checkouts where id = $1`, [caisse.id]))!;
  assert.ok(k.customer_ref.startsWith('cus') && k.payment_method_ref.startsWith('pm'));
  const payee: Caisse = { ...caisse, ...k, status: 'paid', statut_vente: 'paid', one_click_until: new Date(Date.now() + 60_000).toISOString() };
  const r = await Promise.all([1, 2].map(() => accepterOffre(m.upsell, payee, { prixId: u, montantVu: 29700 })));
  assert.ok(r.every((x) => x.ok));
  const pis = s.ecritures('/payment_intents');
  assert.equal(pis.length, 1);
  assert.deepEqual([pis[0].corps.amount, pis[0].corps.customer, pis[0].corps.payment_method, pis[0].corps.confirm], ['29700', k.customer_ref, k.payment_method_ref, 'true']);
  assert.equal((await debits(caisse.sale_id)).length, 2);
}));

test('Stripe : un montant reçu différent du dû ne livre rien', () => avecStripe(async (s) => {
  const p = await prixDe(await offre());
  const m = await tunnel([p]);
  const { caisse, url } = await acheter(bon(m, p, 10000));
  const o = s.payer(sessionDe(url));
  (o.payment_intent as Objet).amount_received = 1;
  await assert.rejects(finaliserSession(sessionDe(url)), /1 received, 10000 expected/);
  assert.equal((await one<{ status: string }>(`select status from sales where id = $1`, [caisse.sale_id]))!.status, 'pending');
}));

test('Stripe : la banque demande une authentification, la page de secours prend le relais', () => avecStripe(async (s) => {
  const p = await prixDe(await offre()), u = await prixDe(await offre({ nom: 'Up' }), { amount_cents: 29700 });
  const m = await tunnel([p], [], u);
  const { caisse, url } = await acheter(bon(m, p, 10000));
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const k = (await caisseParJeton((await one<{ token_hash: string }>(`select token_hash from checkouts where id = $1`, [caisse.id]))!.token_hash)) ?? null;
  assert.equal(k, null); // l'empreinte gardée en base n'ouvre rien
  const payee = { ...caisse, ...(await one<Caisse>(`select customer_ref, payment_method_ref, status, one_click_until from checkouts where id = $1`, [caisse.id]))!, statut_vente: 'paid' };
  s.refuser = 'refus';
  const refuse = await accepterOffre(m.upsell, payee, { prixId: u, montantVu: 29700 });
  assert.ok(!refuse.ok && refuse.carte && /insufficient funds/.test(refuse.erreur));
  s.refuser = 'authentification';
  const r = await accepterOffre(m.upsell, payee, { prixId: u, montantVu: 29700 });
  assert.ok(r.ok && r.url.startsWith('https://checkout.stripe.com/'));
  assert.ok(s.journal.some((j) => /^\/payment_intents\/pi_.*\/cancel$/.test(j.chemin)));
  const cles = s.ecritures('/payment_intents').map((j) => j.cle);
  assert.equal(new Set(cles).size, 2);
  const secours = s.ecritures('/checkout/sessions')[1];
  assert.equal(secours.corps.customer, payee.customer_ref);
  // Revenir en arrière et recliquer rouvre la même page ; payée, elle ajoute la ligne une seule fois.
  const encore = await accepterOffre(m.upsell, payee, { prixId: u, montantVu: 29700 });
  assert.ok(encore.ok && r.ok && encore.url === r.url);
  s.payer(sessionDe(r.url));
  await Promise.all([finaliserSession(sessionDe(r.url)), finaliserSession(sessionDe(r.url))]);
  assert.deepEqual((await debits(caisse.sale_id)).filter((d) => d.status === 'succeeded').map((d) => d.amount_cents), [10000, 29700]);
}));

test('Stripe : un débit dont la réponse s\'est perdue est retrouvé, pas refait', () => avecStripe(async (s) => {
  const p = await prixDe(await offre()), u = await prixDe(await offre(), { amount_cents: 5000 });
  const m = await tunnel([p], [], u);
  const { caisse, url } = await acheter(bon(m, p, 10000));
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const payee = { ...caisse, ...(await one<Caisse>(`select customer_ref, payment_method_ref, status, one_click_until from checkouts where id = $1`, [caisse.id]))!, statut_vente: 'paid' };
  const vrai = stripeFaux!;
  stripeFaux = (me, ch, co, cl) => { const r = vrai(me, ch, co, cl); return ch === '/payment_intents' && me === 'POST' ? { statut: 500, corps: {} } : r; };
  const r = await accepterOffre(m.upsell, payee, { prixId: u, montantVu: 5000 });
  assert.ok(!r.ok && /won’t be charged twice/.test(r.erreur));
  stripeFaux = vrai;
  const [l] = await q<{ id: string; attempt: number }>(`select id, attempt from sale_items where sale_id = $1 and step_id = $2`, [caisse.sale_id, m.upsell]);
  await verifierLigne(l.id, l.attempt);
  await verifierLigne(l.id, l.attempt);
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.amount_cents), [10000, 5000]);
  assert.equal(s.intentions.length, 1);
}));

test('Stripe : plusieurs fois, échéances dans le désordre, arrêt au dernier paiement', () => avecStripe(async (s) => {
  const p = await prixDe(await offre({ nom: 'Plan' }), { type: 'payment_plan', interval: 'month', installments: 3, amount_cents: 9700 });
  const m = await tunnel([p]);
  const { caisse, url } = await acheter(bon(m, p, 9700));
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const [creation] = s.ecritures('/subscriptions');
  const debut = Number(creation.corps.billing_cycle_anchor);
  assert.equal(creation.corps.proration_behavior, 'none');
  assert.equal(creation.corps['items[0][price_data][unit_amount]'], '9700');
  assert.equal(Number(creation.corps.cancel_at), ajouterIntervalle(new Date(debut * 1000), 'month', 2).getTime() / 1000);
  const id = await aboDe(caisse.sale_id);
  const ref = (await lireAbonnement(id))!.provider_ref!;
  const f1 = s.facture(ref, 9700);
  // L'état « actif » d'un événement ancien, arrivé après la facture, ne défait rien.
  await evenement('invoice.paid', f1); await evenement('customer.subscription.updated', { id: ref, status: 'active' }); await evenement('invoice.paid', f1, 'evt_autre');
  assert.deepEqual([(await lireAbonnement(id))!.status, (await lireAbonnement(id))!.installments_paid], ['active', 2]);
  await evenement('invoice.paid', s.facture(ref, 9700));
  const a = (await lireAbonnement(id))!;
  assert.deepEqual([a.status, a.installments_paid], ['completed', 3]);
  assert.equal(s.abonnements.get(ref)!.status, 'canceled');
  await evenement('customer.subscription.deleted', { id: ref });
  assert.equal((await lireAbonnement(id))!.status, 'completed');
  assert.deepEqual((await debits(caisse.sale_id)).map((d) => d.kind), ['initial', 'installment', 'installment']);
}));

test('Stripe : essai gratuit sans rien à payer, carte enregistrée, échec puis arrêt', () => avecStripe(async (s) => {
  const c1 = await cours('Trial course');
  await q(`insert into coupons (code, kind, value, recurring) values ('FIRST10', 'fixed', 1000, false)`);
  const p = await prixDe(await offre({ nom: 'Trial', grants: { courses: [c1] } }), { type: 'subscription', interval: 'month', amount_cents: 4900, trial_days: 7 });
  const m = await tunnel([p]);
  const commande = bon(m, p, 0, { code: 'FIRST10' });
  const { caisse, url } = await acheter(commande);
  assert.equal(s.ecritures('/checkout/sessions')[0].corps.mode, 'setup');
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const id = await aboDe(caisse.sale_id), ref = (await lireAbonnement(id))!.provider_ref!;
  assert.ok(s.ecritures('/subscriptions')[0].corps.trial_end);
  assert.equal(s.ecritures('/invoiceitems')[0].corps.amount, '-1000');
  assert.ok(await ouvert(commande.email, c1));
  // Un état que Stripe n'a pas encore inventé ne change rien ici.
  Object.assign(s.abonnements.get(ref)!, { status: 'resting' });
  await evenement('customer.subscription.updated', { id: ref, status: 'resting' });
  assert.equal((await lireAbonnement(id))!.status, 'trialing');
  s.facture(ref, 0, { billing_reason: 'subscription_create' });
  Object.assign(s.abonnements.get(ref)!, { status: 'past_due' });
  const impayee = s.facture(ref, 0, { status: 'open', amount_due: 3900, payment_intent: { id: 'pi_echec', last_payment_error: { code: 'card_declined', decline_code: 'expired_card' } }, next_payment_attempt: Math.floor(Date.now() / 1000) + 86400 });
  mails.length = 0;
  await evenement('invoice.payment_failed', impayee); await evenement('invoice.payment_failed', impayee, 'evt_bis');
  assert.equal((await lireAbonnement(id))!.status, 'past_due');
  assert.equal(mails.filter((x) => /didn’t go through/.test(x.subject)).length, 1);
  assert.match((await debits(caisse.sale_id))[0].status, /failed/);
  Object.assign(s.abonnements.get(ref)!, { status: 'canceled' });
  await evenement('customer.subscription.deleted', { id: ref });
  assert.equal((await lireAbonnement(id))!.status, 'canceled');
  assert.equal(await ouvert(commande.email, c1), false);
}));

test('Stripe : remboursement fait chez Stripe, litige ouvert puis gagné, puis perdu', () => avecStripe(async (s) => {
  const c1 = await cours('Disputed');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }));
  const m = await tunnel([p]);
  const commande = bon(m, p, 10000);
  const { caisse, url } = await acheter(commande);
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const [d] = await debits(caisse.sale_id);
  s.remboursements.push({ id: 're_dehors', status: 'succeeded', amount: 2500, payment_intent: d.provider_ref, metadata: {} });
  await evenement('charge.refunded', { id: 'ch_1', payment_intent: d.provider_ref }); await evenement('charge.refunded', { id: 'ch_1', payment_intent: d.provider_ref });
  assert.equal((await debits(caisse.sale_id))[0].refunded_cents, 2500);
  const [l] = await q<{ id: string }>(`select id from sale_items where sale_id = $1`, [caisse.sale_id]);
  // Un remboursement du studio, dont le webhook arrive aussi.
  await rembourser(d.id, [{ sale_item_id: l.id, amount_cents: 500 }], null, null);
  await evenement('charge.refunded', { id: 'ch_1', payment_intent: d.provider_ref });
  assert.equal((await debits(caisse.sale_id))[0].refunded_cents, 3000);

  const litige = { id: 'dp_1', payment_intent: d.provider_ref, status: 'needs_response', amount: 7000 };
  s.litiges.set('dp_1', litige);
  await evenement('charge.dispute.created', litige);
  assert.equal(await ouvert(commande.email, c1), false);
  litige.status = 'won';
  await evenement('charge.dispute.closed', litige);
  assert.equal(await ouvert(commande.email, c1), true);
  litige.status = 'lost';
  await evenement('charge.dispute.closed', litige); await evenement('charge.dispute.closed', litige);
  assert.equal(await ouvert(commande.email, c1), false);
  assert.deepEqual((await evenements('charge.refunded', caisse.sale_id)).map((e) => e.amount_cents), [2500, 500, 7000]);
  assert.equal((await one<{ status: string }>(`select status from sales where id = $1`, [caisse.sale_id]))!.status, 'refunded');
}));

test('Stripe : un litige perdu sur une seule échéance ferme l\'accès, et arrête aussi l\'abonnement', () => avecStripe(async (s) => {
  const c1 = await cours('Disputed month');
  const p = await prixDe(await offre({ grants: { courses: [c1] } }), { type: 'subscription', interval: 'month', amount_cents: 4900 });
  const m = await tunnel([p]);
  const commande = bon(m, p, 4900);
  const { caisse, url } = await acheter(commande);
  s.payer(sessionDe(url)); await finaliserSession(sessionDe(url));
  const id = await aboDe(caisse.sale_id), ref = (await lireAbonnement(id))!.provider_ref!;
  await evenement('invoice.paid', s.facture(ref, 4900));
  const deuxieme = (await debits(caisse.sale_id)).find((d) => d.kind === 'renewal')!;
  const litige = { id: 'dp_mois', payment_intent: deuxieme.provider_ref, status: 'needs_response', amount: 4900 };
  s.litiges.set('dp_mois', litige);
  await evenement('charge.dispute.created', litige);
  assert.equal(await ouvert(commande.email, c1), false);
  assert.equal((await lireAbonnement(id))!.status, 'active');
  litige.status = 'won';
  await evenement('charge.dispute.closed', litige);
  assert.equal(await ouvert(commande.email, c1), true);
  litige.status = 'lost';
  await evenement('charge.dispute.closed', litige); await evenement('charge.dispute.closed', litige);
  assert.equal(await ouvert(commande.email, c1), false);
  assert.equal((await lireAbonnement(id))!.status, 'canceled');
  assert.equal(s.abonnements.get(ref)!.status, 'canceled');
  assert.deepEqual((await evenements('charge.refunded', caisse.sale_id)).map((e) => e.amount_cents), [4900]);
}));

test('Stripe : les événements de l\'espace membre et les signatures fausses ne sont pas pris', () => avecStripe(async () => {
  assert.equal(await evenement('checkout.session.completed', { id: 'cs_test_ailleurs', metadata: {} }), null);
  assert.equal(await evenement('invoice.paid', { id: 'in_x', subscription: 'sub_ailleurs', customer: 'cus_ailleurs' }), null);
  assert.equal(await evenement('charge.refunded', { id: 'ch_x', payment_intent: 'pi_ailleurs', metadata: {} }), null);
  assert.equal(await recevoirStripeVentes('{}', 't=1,v1=00'), null);
}));

test('une vente confirmée deux fois ne s\'écrit qu\'une fois', async () => {
  const p = await prixDe(await offre());
  const m = await tunnel([p]);
  const { caisse } = await acheter(bon(m, p, 10000));
  assert.equal(await confirmerVente(caisse.sale_id, { reference: 'autre', montant_cents: 10000 }), false);
  assert.equal((await debits(caisse.sale_id)).length, 1);
});

// ── L'administration ────────────────────────────────────────────────────────────────────────────────────────
const formulaire = (o: Record<string, string | string[]>): FormData => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };

test('un prix vendu garde son montant : le changer en crée un nouveau, à sa place sur les pages', async () => {
  const o = await creerOffre('Priced', lirePrix(formulaire({ type: 'one_time', amount: '49,50', currency: 'USD' })));
  const [p] = await prixDeLOffre(o);
  assert.equal(p.amount_cents, 4950);
  const m = await tunnel([p.id]);
  assert.equal(await modifierPrix(p.id, lirePrix(formulaire({ type: 'one_time', amount: '59', currency: 'USD' }))), 'modifie');
  const { caisse } = await acheter(bon(m, p.id, 5900));
  assert.equal(await modifierPrix(p.id, lirePrix(formulaire({ type: 'one_time', amount: '59', currency: 'USD', label: 'Early bird' }))), 'modifie', 'le nom seul peut changer');
  assert.equal(await modifierPrix(p.id, lirePrix(formulaire({ type: 'one_time', amount: '79', currency: 'USD' }))), 'remplace');
  const apres = await prixDeLOffre(o);
  assert.deepEqual(apres.map((x) => [x.amount_cents, Boolean(x.archived_at), x.vendus, x.pages]), [[7900, false, 0, 1], [5900, true, 1, 0]]);
  assert.equal((await debits(caisse.sale_id))[0].amount_cents, 5900);
  await acheter(bon(m, apres[0].id, 7900));
  await assert.rejects(modifierPrix(p.id, lirePrix(formulaire({ type: 'one_time', amount: '1', currency: 'USD' }))), /no longer exists/);
});
test('les saisies de prix impossibles sont refusées', () => {
  const abo = { type: 'subscription', amount: '10', currency: 'USD', interval: 'month', interval_count: '1' };
  for (const [f, attendu] of [
    [{ ...abo, amount: '0' }, /at least 0\.50/], [{ ...abo, amount: '-5' }, /Enter the price/], [{ ...abo, interval_count: '13' }, /one year/], [{ ...abo, interval_count: '0' }, /how often/],
    [{ ...abo, trial_days: '800' }, /730/], [{ ...abo, currency: 'JPY' }, /currency/], [{ ...abo, type: 'payment_plan', installments: '1' }, /2 to 60/], [{ ...abo, setup_fee: 'abc' }, /setup fee/], [{ ...abo, type: 'free' }, /how this price/],
  ] as const) assert.throws(() => lirePrix(formulaire(f as Record<string, string>)), attendu);
  assert.equal(lirePrix(formulaire({ type: 'one_time', amount: '0', currency: 'USD' })).amount_cents, 0);
});
test('ce qu\'une offre donne : seulement des éléments qui existent et des liens https', async () => {
  const c1 = await cours('Given course');
  const d = await lireDons(formulaire({ courses: [c1, randomUUID(), 'x'], file_name: ['Workbook', ''], file_url: ['https://files.example.com/w.pdf', ''] }));
  assert.deepEqual(d, { courses: [c1], files: [{ name: 'Workbook', url: 'https://files.example.com/w.pdf' }] });
  for (const url of ['javascript:alert(1)', 'http://files.example.com/w.pdf', 'workbook.pdf']) await assert.rejects(lireDons(formulaire({ file_name: 'W', file_url: url })), /https/);
});
test('coupon : valable jusqu\'à la fin du dernier jour dans le fuseau du site, appliqué puis fermé', async () => {
  const o = await creerOffre('Couponed', lirePrix(formulaire({ type: 'one_time', amount: '50', currency: 'USD' })));
  const [p] = await prixDeLOffre(o);
  await ecrireCoupon(null, formulaire({ code: ' spring-20 ', kind: 'fixed', value: '20', currency: 'USD', toutes: 'non', offers: o, expires: '2031-03-01', max_uses: '5' }), 'America/New_York');
  const c = (await listeCoupons('America/New_York')).find((x) => x.code === 'SPRING-20')!;
  assert.deepEqual([Number(c.value), c.offer_ids, c.jour, c.max_uses, c.expire, new Date(c.expires_at!).toISOString()], [2000, [o], '2031-03-01', 5, false, '2031-03-02T05:00:00.000Z']);
  await assert.rejects(ecrireCoupon(null, formulaire({ code: 'SPRING-20', kind: 'percent', value: '10', toutes: 'oui' }), 'UTC'), /already exists/);
  await assert.rejects(ecrireCoupon(null, formulaire({ code: 'MUCH', kind: 'percent', value: '120', toutes: 'oui' }), 'UTC'), /between 1 and 100/);
  await assert.rejects(ecrireCoupon(null, formulaire({ code: 'NONE', kind: 'percent', value: '10', toutes: 'non' }), 'UTC'), /at least one offer/);
  const m = await tunnel([p.id]);
  await acheter(bon(m, p.id, 3000, { code: 'spring-20' }));
  await ecrireCoupon(c.id, formulaire({ kind: 'percent', value: '12.5', toutes: 'oui', recurring: 'every', expires: '2020-01-01' }), 'UTC');
  const apres = (await listeCoupons('UTC')).find((x) => x.id === c.id)!;
  assert.deepEqual([Number(apres.value), apres.offer_ids, apres.recurring, apres.max_uses, apres.expire, apres.used], [12.5, [], true, null, true, 1]);
  const r = await passerCommande(bon(m, p.id, 4375, { code: 'SPRING-20' }), VISITEUR);
  assert.ok(!r.ok);
});
test('la liste des commandes : filtres, totaux nets, essais hors des chiffres, export sans formule', async () => {
  const o = await creerOffre('=Listed', lirePrix(formulaire({ type: 'one_time', amount: '100', currency: 'USD' })));
  const [p] = await prixDeLOffre(o);
  const m = await tunnel([p.id]);
  const a = await acheter(bon(m, p.id, 10000, { email: 'find_me@example.com', prenom: 'Grace' })), b = await acheter(bon(m, p.id, 10000));
  const ligne = (await one<{ id: string }>(`select id from sale_items where sale_id = $1`, [b.caisse.sale_id]))!.id, debit = (await debits(b.caisse.sale_id))[0].id;
  await rembourser(debit, [{ sale_item_id: ligne, amount_cents: 2500 }], 'Goodwill', null);
  assert.deepEqual(await resumeVentes({ offre: o }, 'UTC'), { n: 2, net: [{ currency: 'USD', cents: 17500 }] });
  assert.equal((await chercherVentes({ texte: 'find_me' }, 'UTC', 1)).length, 1);
  assert.equal((await chercherVentes({ texte: 'grace ex', offre: o }, 'UTC', 1)).length, 1);
  assert.equal((await chercherVentes({ texte: 'find%me', offre: o }, 'UTC', 1)).length, 0);
  const fiche = (await lireFiche(a.caisse.sale_id))!;
  assert.equal((await chercherVentes({ texte: `#${fiche.number}`, offre: o }, 'UTC', 1)).length, 1);
  assert.deepEqual((await chercherVentes({ etat: 'partially_refunded', offre: o }, 'UTC', 1)).map((v) => [v.id, Number(v.encaisse), Number(v.rembourse)]), [[b.caisse.sale_id, 10000, 2500]]);
  const jour = new Date().toISOString().slice(0, 10), demain = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  assert.equal((await chercherVentes({ du: jour, au: jour, offre: o }, 'UTC', 1)).length, 2);
  assert.equal((await chercherVentes({ du: demain, offre: o }, 'UTC', 1)).length, 0);
  assert.deepEqual((await debitsDeFiche(b.caisse.sale_id)).map((d) => [d.lignes[0].reste, d.remboursements[0].reason]), [[7500, 'Goodwill']]);
  const [v] = await chercherVentes({ texte: 'find_me' }, 'UTC', 1);
  assert.match(ecrireCsv([[v.offres]]), /'=Listed/);
  const env = process.env as Record<string, string | undefined>, avant = env.NODE_ENV;
  env.NODE_ENV = 'production';
  try {
    assert.equal((await resumeVentes({ offre: o }, 'UTC')).n, 0, 'les essais ne comptent pas hors développement');
    assert.equal((await resumeVentes({ offre: o, etat: 'test' }, 'UTC')).n, 2);
  } finally { env.NODE_ENV = avant; }
  assert.equal(await lireOffre('not-an-id'), null);
});
test('un prix ajouté à une offre se vend en abonnement et se retrouve dans la liste', async () => {
  const o = await creerOffre('Club', lirePrix(formulaire({ type: 'one_time', amount: '300', currency: 'USD' })));
  const p = await ajouterPrix(o, lirePrix(formulaire({ type: 'subscription', amount: '20', currency: 'USD', interval: 'month', interval_count: '1' })));
  const m = await tunnel([p]);
  const { caisse } = await acheter(bon(m, p, 2000));
  const [a] = await chercherAbonnements({ vente: caisse.sale_id });
  assert.deepEqual([a.titre, a.status, a.amount_cents], ['Club', 'active', 2000]);
  assert.ok((await chercherAbonnements({ etat: 'active', texte: a.email })).some((x) => x.id === a.id));
  assert.equal((await chercherAbonnements({ etat: 'ended', texte: a.email })).length, 0);
});
test('la fin du délai du tunnel ferme la caisse à ce visiteur, pas aux autres, et ne reprend rien de ce qui est payé', async () => {
  const p = await prixDe(await offre()), u = await prixDe(await offre({ nom: 'Next' }));
  const m = await tunnel([p], [], u);
  const regler = () => q(`update funnels set settings = settings || $2::text::jsonb where id = $1`, [m.tunnel, JSON.stringify({ deadline: { days: 3, redirect_step: m.merci } })]);
  const passage = (visiteur: string, jours: number) => q(`insert into page_views (step_id, visitor, at) values ($1, $2, now() - make_interval(days => $3::int))`, [m.caisse, visiteur, jours]);
  await passage('visiteur-ancien-0001', 4);
  await passage('visiteur-recent-0001', 1);
  const aTemps = bon(m, p, 10000);
  const avant = await acheter(aTemps, { ...VISITEUR, visiteur: 'visiteur-ancien-0001' });
  await regler();
  const r = await passerCommande(bon(m, p, 10000, { email: 'late@example.com' }), { ...VISITEUR, visiteur: 'visiteur-ancien-0001' });
  assert.ok(!r.ok && /This offer has ended/.test(r.erreur));
  assert.equal(await one(`select 1 from contacts where email = 'late@example.com'`), null);
  assert.ok((await passerCommande(aTemps, { ...VISITEUR, visiteur: 'visiteur-ancien-0001' })).ok, 'le même formulaire, déjà payé, mène à la suite');
  assert.ok((await accepterOffre(m.upsell, avant.caisse, { prixId: u, montantVu: 10000 })).ok, 'l\'offre d\'après l\'achat garde sa propre limite');
  await acheter(bon(m, p, 10000), { ...VISITEUR, visiteur: 'visiteur-recent-0001' });
  await q(`update funnel_steps set published = false where id = $1`, [m.merci]);
  await acheter(bon(m, p, 10000), { ...VISITEUR, visiteur: 'visiteur-ancien-0001' });
});
test('Stripe : délai passé, la page de paiement restée ouverte se ferme ; payée à temps, la commande est gardée', () => avecStripe(async (s) => {
  const p = await prixDe(await offre());
  const m = await tunnel([p]);
  await q(`insert into page_views (step_id, visitor, at) values ($1, 'visiteur-stripe-0001', now() - interval '4 days')`, [m.caisse]);
  const v = { ...VISITEUR, visiteur: 'visiteur-stripe-0001' }, ouverte = bon(m, p, 10000), payee = bon(m, p, 10000);
  const a = await acheter(ouverte, v), b = await acheter(payee, v);
  s.payer(sessionDe(b.url));
  await q(`update funnels set settings = settings || $2::text::jsonb where id = $1`, [m.tunnel, JSON.stringify({ deadline: { days: 3, redirect_step: m.merci } })]);
  const r = await passerCommande(ouverte, v);
  assert.ok(!r.ok && /This offer has ended/.test(r.erreur));
  assert.equal(s.sessions.get(sessionDe(a.url))!.status, 'expired');
  assert.equal((await debits(a.caisse.sale_id)).length, 0);
  const gardee = await passerCommande(payee, v);
  assert.ok(gardee.ok && !gardee.url.startsWith('https://checkout.stripe.com'));
  assert.deepEqual((await debits(b.caisse.sale_id)).map((d) => d.amount_cents), [10000]);
}));

test('un site de démonstration ouvre les cartes d\'essai à tous ; un vrai site jamais', async () => {
  const { enProduction, essaiPermis, ventesComptees } = await import('../src/lib/studio/ventes/reglages');
  const env = process.env as Record<string, string | undefined>, avant = { n: env.NODE_ENV, d: env.DEMO_SITE };
  try {
    env.NODE_ENV = 'production'; delete env.DEMO_SITE;
    assert.equal(enProduction(), true); assert.equal(await essaiPermis(), false); assert.equal(ventesComptees('s'), 'not s.test');
    env.DEMO_SITE = 'demo-{PROJECT}'; assert.equal(enProduction(), true); // un modèle laissé tel quel n'ouvre rien
    env.DEMO_SITE = 'demo'; assert.equal(enProduction(), false); assert.equal(await essaiPermis(), true); assert.equal(ventesComptees('s'), 'true');
  } finally { env.NODE_ENV = avant.n; if (avant.d === undefined) delete env.DEMO_SITE; else env.DEMO_SITE = avant.d; }
});
