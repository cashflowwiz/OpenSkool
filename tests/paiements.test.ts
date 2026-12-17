// Les deux moyens de paiement de bout en bout : un événement signé arrive, la commande s'écrit, l'accès suit.
// Les appels sortants (API Stripe, envoi d'e-mail) sont simulés : aucun réseau. Base en mémoire.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { recevoirWhop, signerWhop } from '../src/lib/paiements/whop';
import { recevoirStripe, signerStripe } from '../src/lib/paiements/stripe';

process.env.WHOP_WEBHOOK_SECRET = 'ws_secret_essai_123456';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_essai123456';
process.env.STRIPE_SECRET_KEY = 'rk_test_essai123456';
process.env.RESEND_API_KEY = 're_essai';
process.env.MAIL_FROM = 'Essai <essai@example.com>';

const reponses = new Map<string, unknown>();
const vrai = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith('https://api.resend.com/')) return new Response('{"id":"x"}', { status: 200 });
    for (const [debut, corps] of reponses) if (u.startsWith(debut)) return new Response(JSON.stringify(corps), { status: 200 });
    return vrai(url);
  }) as typeof fetch;
});

const ts = () => String(Math.floor(Date.now() / 1000));
let n = 0;
function whop(type: string, data: unknown): Request {
  const corps = JSON.stringify({ type, data, timestamp: new Date().toISOString() });
  const id = `msg_${++n}`;
  const t = ts();
  return new Request('http://x/api/paiements/whop', { method: 'POST', body: corps, headers: {
    'webhook-id': id, 'webhook-timestamp': t, 'webhook-signature': `v1,${signerWhop(process.env.WHOP_WEBHOOK_SECRET!, id, t, corps)}` } });
}
function stripe(type: string, objet: unknown): Request {
  const corps = JSON.stringify({ id: `evt_${++n}`, type, data: { object: objet } });
  const t = ts();
  return new Request('http://x/api/paiements/stripe', { method: 'POST', body: corps, headers: { 'stripe-signature': `t=${t},v1=${signerStripe(process.env.STRIPE_WEBHOOK_SECRET!, t, corps)}` } });
}
const commande = async (uuid: string) => (await q<Record<string, unknown>>(
  `select o.*, (select bool_or(is_fulfillable) from order_items i where i.order_uuid = o.uuid) as acces from orders o where uuid = $1`, [uuid]))[0];

test('Whop, API v1 : un abonnement annuel se lit comme tel, le revenu hors taxes', async () => {
  await q(`insert into products (slug, title, payment_ref, published) values ('w', 'W', 'prod_w', true)`);
  const membre = { id: 'mem_1', status: 'active', product: { id: 'prod_w' }, plan: { id: 'plan_w' }, user: { email: 'w@example.com', name: 'Wanda Essai' },
    billing_period_days: 365, current_period_end: '2027-12-01T00:00:00Z', renewal_price: 120, most_recent_action: 'renewing_on', manage_url: 'https://whop.com/manage/mem_1' };
  assert.equal((await recevoirWhop(whop('membership.activated', membre))).statut, 200);
  const r = await recevoirWhop(whop('payment.succeeded', { id: 'pay_1', total: 120, tax: { amount: 20 }, currency: 'eur', paid_at: new Date().toISOString(),
    membership: membre, product: { id: 'prod_w' }, plan: { id: 'plan_w' }, user: membre.user }));
  assert.equal(r.statut, 200);
  const o = await commande('wh_mem_1');
  assert.equal(o.mode, 'subscription');
  assert.equal(o.interval, 'year');
  assert.equal(o.subscription_status, 'active');
  assert.equal(Number(o.amount_excl_tax), 100);
  assert.equal(o.acces, true);
  const [p] = await q<{ amount_excl_tax: string; receipt_url: string }>(`select amount_excl_tax, receipt_url from payments where uuid = 'pay_1'`);
  assert.equal(Number(p.amount_excl_tax), 100);
  assert.equal(p.receipt_url, 'https://whop.com/billing/receipt/pay_1/');
  // Désactivée avant la fin de l'année payée : l'accès reste ouvert jusqu'au dernier jour payé.
  await recevoirWhop(whop('membership.deactivated', { ...membre, status: 'expired' }));
  const g = await commande('wh_mem_1');
  assert.equal(g.acces, true);
  assert.equal(g.subscription_status, 'canceling');
  assert.equal(new Date(g.expires_at as string).toISOString(), '2027-12-01T00:00:00.000Z');
});

test('Whop, messages mesurés dans son environnement de test : adhésion avant le paiement, remboursements en deux fois', async () => {
  await q(`insert into products (slug, title, payment_ref, published) values ('wm', 'WM', 'prod_wm', true)`);
  const dans = (j: number) => new Date(Date.now() + j * 86_400_000).toISOString();
  const usd = (amount: string) => ({ amount, currency: 'usd', decimals: 2, display_decimals: 2 });
  // L'adhésion ne porte aucun e-mail.
  const adhesion = (id: string, x: object = {}) => ({ id, status: 'active', product: { id: 'prod_wm', title: 'WM' }, product_id: 'prod_wm', variant_id: 'plan_wm', billing_period_days: 365,
    current_period_start: dans(0), current_period_end: dans(365), renewal_price: usd('29.99'), most_recent_action: 'renewing_on', cancel_at_period_end: false, manage_url: null, member_id: 'mber_1', user_id: 'user_1', ...x });
  const paiement = (id: string, mem: string, x: object = {}) => ({ id, membership_id: mem, product_id: 'prod_wm', variant_id: 'plan_wm', currency: 'usd', customer_email: `${mem}@example.com`.toLowerCase(),
    total: usd('36.29'), subtotal: usd('29.99'), tax: { amount: usd('6.30') }, paid_at: dans(0), billing_reason: 'subscription_create', user: { id: 'user_1', name: null }, ...x });
  const remboursement = (id: string, pay: string, mem: string, amount: number) => ({ id, amount, currency: 'usd', status: 'succeeded',
    payment: { id: pay, total: 36.29, subtotal: 29.99, tax_amount: 6.3, currency: 'usd', paid_at: dans(0), membership: { id: mem, status: 'active' }, plan: { id: 'plan_wm' }, product: { id: 'prod_wm' }, user: { email: `${mem}@example.com`.toLowerCase(), name: null } } });

  await recevoirWhop(whop('membership.activated', adhesion('mem_A')));
  assert.equal(await commande('wh_mem_A'), undefined);
  await recevoirWhop(whop('payment.succeeded', paiement('pay_A', 'mem_A')));
  let o = await commande('wh_mem_A');
  assert.equal(o.acces, true);
  assert.equal(o.interval, 'year');
  assert.ok(o.current_period_ends_at);
  assert.equal(Number(o.amount_excl_tax), 29.99);
  // Résiliée en fin de période, puis remboursée en partie : la résiliation et sa date de fin restent.
  await recevoirWhop(whop('membership.cancel_at_period_end_changed', adhesion('mem_A', { cancel_at_period_end: true, most_recent_action: 'canceling_on' })));
  const fin = String((await commande('wh_mem_A')).expires_at);
  await recevoirWhop(whop('refund.created', remboursement('rf_1', 'pay_A', 'mem_A', 10)));
  await recevoirWhop(whop('refund.updated', remboursement('rf_1', 'pay_A', 'mem_A', 10)));
  o = await commande('wh_mem_A');
  assert.equal(o.subscription_status, 'canceling');
  assert.equal(String(o.expires_at), fin);
  assert.equal(o.acces, true);
  // Le reste remboursé : l'accès se ferme, et rien de ce que Whop renvoie ensuite ne le rouvre.
  await recevoirWhop(whop('refund.created', remboursement('rf_2', 'pay_A', 'mem_A', 26.29)));
  o = await commande('wh_mem_A');
  assert.equal(o.acces, false);
  assert.equal(o.subscription_status, 'expired');
  const [p] = await q<{ status: string; r: string }>(`select status, refunded_amount_excl_tax as r from payments where uuid = 'pay_A'`);
  assert.equal(p.status, 'refunded');
  assert.equal(Number(p.r), 29.99);
  for (const [t, d] of [['membership.activated', adhesion('mem_A')], ['payment.succeeded', paiement('pay_A', 'mem_A')], ['membership.deactivated', adhesion('mem_A', { status: 'canceled' })]] as const) {
    await recevoirWhop(whop(t, d));
    o = await commande('wh_mem_A');
    assert.equal(o.acces, false, t);
    assert.equal(o.subscription_status, 'expired', t);
  }

  // Arrêtée par Whop après des cartes refusées : la période en cours, jamais payée, ne se garde pas.
  await recevoirWhop(whop('payment.succeeded', paiement('pay_B', 'mem_B', { paid_at: dans(-40) })));
  await recevoirWhop(whop('membership.deactivated', adhesion('mem_B', { status: 'canceled', current_period_start: dans(-10), current_period_end: dans(20) })));
  assert.equal((await commande('wh_mem_B')).acces, false);
  // Arrêtée par le vendeur pendant une période payée : l'accès reste jusqu'au bout.
  await recevoirWhop(whop('payment.succeeded', paiement('pay_C', 'mem_C')));
  await recevoirWhop(whop('membership.deactivated', adhesion('mem_C', { status: 'canceled' })));
  o = await commande('wh_mem_C');
  assert.equal(o.acces, true);
  assert.equal(o.subscription_status, 'canceling');
});

test('Whop : un envoi mal signé est refusé', async () => {
  const req = new Request('http://x', { method: 'POST', body: '{}', headers: { 'webhook-id': 'a', 'webhook-timestamp': ts(), 'webhook-signature': 'v1,AAAA' } });
  assert.equal((await recevoirWhop(req)).statut, 401);
});

test('Stripe : l\'abonnement est relu chez Stripe, l\'accès suit son statut', async () => {
  await q(`insert into products (slug, title, payment_ref, published) values ('s', 'S', 'prod_s', true)`);
  const sub = (status: string) => ({ id: 'sub_1', status, cancel_at_period_end: false, cancel_at: null, start_date: 1_700_000_000, created: 1_700_000_000,
    current_period_end: Math.floor(Date.now() / 1000) + 20 * 86400, currency: 'eur', ended_at: status === 'canceled' ? Math.floor(Date.now() / 1000) : null,
    customer: { id: 'cus_1', email: 'S@Example.com', name: 'Sam Essai' },
    items: { data: [{ quantity: 1, price: { id: 'price_s', product: 'prod_s', unit_amount: 1200, currency: 'eur', recurring: { interval: 'month', interval_count: 1 } } }] } });
  reponses.set('https://api.stripe.com/v1/subscriptions/sub_1', sub('active'));
  reponses.set('https://api.stripe.com/v1/invoices?subscription=sub_1', { data: [{ id: 'in_1', status: 'paid', amount_paid: 1200, tax: 200, currency: 'eur',
    status_transitions: { paid_at: Math.floor(Date.now() / 1000) - 3600 }, hosted_invoice_url: 'https://invoice.stripe.com/i/in_1', charge: { amount_refunded: 0, refunded: false } }] });
  const r = await recevoirStripe(stripe('customer.subscription.updated', { id: 'sub_1' }));
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  let o = await commande('st_sub_1');
  assert.equal(o.email, 's@example.com');
  assert.equal(o.interval, 'month');
  assert.equal(Number(o.amount_excl_tax), 10);
  assert.equal(o.customer_ref, 'cus_1');
  assert.equal(o.acces, true);
  // Arrêté avant la fin de la période payée : l'accès reste ouvert jusque-là.
  reponses.set('https://api.stripe.com/v1/subscriptions/sub_1', sub('canceled'));
  await recevoirStripe(stripe('customer.subscription.deleted', { id: 'sub_1' }));
  o = await commande('st_sub_1');
  assert.equal(o.subscription_status, 'canceling');
  assert.equal(o.acces, true);
  assert.ok(o.expires_at && new Date(o.expires_at as string) > new Date());
  // Arrêté par Stripe après des cartes refusées : la période en cours n'est pas payée, l'accès se ferme.
  reponses.set('https://api.stripe.com/v1/subscriptions/sub_1', { ...sub('canceled'), cancellation_details: { reason: 'payment_failed' }, latest_invoice: { id: 'in_2', status: 'open' } });
  await recevoirStripe(stripe('customer.subscription.updated', { id: 'sub_1' }));
  o = await commande('st_sub_1');
  assert.equal(o.subscription_status, 'expired');
  assert.equal(o.acces, false);
  reponses.set('https://api.stripe.com/v1/subscriptions/sub_1', sub('canceled'));
  // Remboursé en entier : l'accès se ferme tout de suite.
  reponses.set('https://api.stripe.com/v1/invoices?subscription=sub_1', { data: [{ id: 'in_1', status: 'paid', amount_paid: 1200, tax: 200, currency: 'eur',
    status_transitions: { paid_at: Math.floor(Date.now() / 1000) - 3600 }, charge: { amount_refunded: 1200, refunded: true } }] });
  reponses.set('https://api.stripe.com/v1/charges/ch_1', { invoice: { subscription: 'sub_1' } });
  await recevoirStripe(stripe('charge.refunded', { id: 'ch_1' }));
  o = await commande('st_sub_1');
  assert.equal(o.subscription_status, 'expired');
  assert.equal(o.acces, false);
});

test('Stripe : un envoi mal signé est refusé, un secret absent répond 503', async () => {
  const req = new Request('http://x', { method: 'POST', body: '{}', headers: { 'stripe-signature': `t=${ts()},v1=${'0'.repeat(64)}` } });
  assert.equal((await recevoirStripe(req)).statut, 401);
  const avant = process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  assert.equal((await recevoirStripe(new Request('http://x', { method: 'POST', body: '{}' }))).statut, 503);
  process.env.STRIPE_WEBHOOK_SECRET = avant;
});
