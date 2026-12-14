// Un abonné qui part garde l'accès jusqu'au dernier jour payé, puis le perd tout seul ; seul un remboursement complet
// ferme tout de suite. Les membres comptés sont les abonnés qui se renouvellent et ceux en cours d'annulation.
// Base vide, en mémoire ; aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { recevoirWhop, signerWhop } from '../src/lib/paiements/whop';
import { fermerAccesEchus } from '../src/lib/acces-echus';
import { carteCommunaute } from '../src/lib/communaute';

process.env.WHOP_WEBHOOK_SECRET = 'ws_secret_echus_123456';
let n = 0;
function whop(type: string, data: unknown): Request {
  const corps = JSON.stringify({ type, data, timestamp: new Date().toISOString() });
  const id = `msg_echus_${++n}`;
  const t = String(Math.floor(Date.now() / 1000));
  return new Request('http://x/api/paiements/whop', { method: 'POST', body: corps, headers: {
    'webhook-id': id, 'webhook-timestamp': t, 'webhook-signature': `v1,${signerWhop(process.env.WHOP_WEBHOOK_SECRET!, id, t, corps)}` } });
}
const etat = async (uuid: string) => (await q<{ abo: string; acces: boolean; fin: Date | null }>(
  `select o.subscription_status as abo, o.expires_at as fin,
          (select bool_or(is_fulfillable) from order_items i where i.order_uuid = o.uuid) as acces from orders o where uuid = $1`, [uuid]))[0];
const jours = (j: number) => new Date(Date.now() + j * 86400e3).toISOString();
const membre = (id: string, fin: string, extra: object = {}) => ({ id, status: 'active', product: { id: 'prod_e' }, plan: { id: 'plan_e' },
  user: { email: `${id}@example.com`, name: 'Essai Echus' }, billing_period_days: 365, current_period_end: fin, renewal_price: 497, ...extra });

test('trois abonnés : actif, en cours d\'annulation, période échue', async () => {
  await q(`insert into products (slug, title, payment_ref, published) values ('e', 'E', 'prod_e', true)`);
  for (const id of ['mem_actif', 'mem_part', 'mem_fini']) await recevoirWhop(whop('membership.activated', membre(id, jours(id === 'mem_fini' ? 3 : 200))));
  assert.equal((await carteCommunaute()).membres, 3);

  // En cours d'annulation, fin dans 200 jours : l'accès reste ouvert et la date de fin est notée.
  await recevoirWhop(whop('membership.updated', membre('mem_part', jours(200), { cancel_at_period_end: true })));
  let e = await etat('wh_mem_part');
  assert.equal(e.abo, 'canceling');
  assert.equal(e.acces, true);
  assert.ok(e.fin && Math.abs(new Date(e.fin).getTime() - new Date(jours(200)).getTime()) < 5000);
  // Whop le désactive avant terme : rien ne change, l'accès court jusqu'à la fin payée.
  await recevoirWhop(whop('membership.deactivated', membre('mem_part', jours(200), { status: 'canceled', cancel_at_period_end: true })));
  e = await etat('wh_mem_part');
  assert.equal(e.abo, 'canceling');
  assert.equal(e.acces, true);

  // Désactivé à 3 jours de la fin : gardé, puis la date passe (simulée ici) et l'accès se ferme seul.
  await recevoirWhop(whop('membership.deactivated', membre('mem_fini', jours(3), { status: 'canceled' })));
  assert.equal((await etat('wh_mem_fini')).acces, true);
  await q(`update orders set expires_at = now() - interval '1 hour' where uuid = 'wh_mem_fini'`);
  await fermerAccesEchus(true);
  e = await etat('wh_mem_fini');
  assert.equal(e.abo, 'expired');
  assert.equal(e.acces, false);
  const [f] = await q<{ ended_at: Date | null; access_revoked_at: Date | null }>(`select ended_at, access_revoked_at from orders where uuid = 'wh_mem_fini'`);
  assert.ok(f.ended_at && f.access_revoked_at, 'le départ est daté, il compte dans le churn');

  // L'actif n'a pas de fin d'accès et n'est pas touché.
  e = await etat('wh_mem_actif');
  assert.equal(e.abo, 'active');
  assert.equal(e.acces, true);
  assert.equal(e.fin, null);

  // Membres : l'actif et celui en cours d'annulation ; plus celui dont la période est finie.
  assert.equal((await carteCommunaute()).membres, 2);

  // Il se réabonne : plus de date de fin.
  await recevoirWhop(whop('membership.updated', membre('mem_part', jours(200), { cancel_at_period_end: false })));
  e = await etat('wh_mem_part');
  assert.equal(e.abo, 'active');
  assert.equal(e.fin, null);
});

test('un remboursement complet ferme tout de suite, même avant la fin payée', async () => {
  const m = membre('mem_rembourse', jours(300));
  await recevoirWhop(whop('membership.activated', m));
  await recevoirWhop(whop('payment.succeeded', { id: 'pay_r', total: 497, currency: 'eur', paid_at: new Date().toISOString(), membership: m, product: m.product, plan: m.plan, user: m.user }));
  assert.equal((await etat('wh_mem_rembourse')).acces, true);
  await recevoirWhop(whop('refund.created', { id: 'rf_1', amount: 497, status: 'succeeded', payment: { id: 'pay_r', total: 497, membership: m, product: m.product, plan: m.plan, user: m.user } }));
  const e = await etat('wh_mem_rembourse');
  assert.equal(e.acces, false);
  assert.equal(e.abo, 'expired');
});
