// Les événements Whop : un renvoi tardif ne rouvre pas un accès fermé, un doublon simultané ne passe qu'une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q } from '../src/lib/db';
import { recevoirWhop, signerWhop } from '../src/lib/paiements/whop';

const SECRET = 'ws_essai_secret_de_test_123456';
process.env.WHOP_WEBHOOK_SECRET = SECRET;
let n = 0;

function envoi(corps: object, id = `msg_essai_${++n}`) {
  const brut = JSON.stringify(corps);
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request('http://localhost/api/paiements/whop', {
    method: 'POST', body: brut,
    headers: { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${signerWhop(SECRET, id, ts, brut)}` },
  });
}
const ouvert = async (email: string) => (await q<{ ok: boolean }>(
  `select bool_or(i.is_fulfillable) as ok from orders o join order_items i on i.order_uuid = o.uuid where o.email = $1`, [email]))[0]?.ok ?? null;
const iso = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 3600e3).toISOString();

test('un paiement renvoyé en retard ne rouvre pas un accès fermé', async () => {
  await q(`insert into products (slug, title, payment_ref, published) values ('whop-essai','Essai','prod_essai',true)`);
  const email = 'tardif@example.com';
  const user = { email, name: 'Essai Tardif' };
  const produit = { id: 'prod_essai' };
  await recevoirWhop(envoi({ type: 'membership.activated', timestamp: iso(0), data: { id: 'mem_tardif', status: 'active', product: produit, user } }));
  assert.equal(await ouvert(email), true);
  await recevoirWhop(envoi({ type: 'membership.deactivated', timestamp: iso(48), data: { id: 'mem_tardif', status: 'expired', product: produit, user } }));
  assert.equal(await ouvert(email), false);
  // Le paiement d'avant la fermeture, renvoyé par Whop après coup : l'accès reste fermé.
  await recevoirWhop(envoi({ type: 'payment.succeeded', timestamp: iso(1), data: { id: 'pay_vieux', paid_at: iso(1), total: 99, currency: 'eur', product: produit, membership: { id: 'mem_tardif' }, user } }));
  assert.equal(await ouvert(email), false);
  // Un vrai paiement, fait après la fermeture, le rouvre.
  await recevoirWhop(envoi({ type: 'payment.succeeded', timestamp: iso(72), data: { id: 'pay_neuf', paid_at: iso(72), total: 99, currency: 'eur', product: produit, membership: { id: 'mem_tardif' }, user } }));
  assert.equal(await ouvert(email), true);
});

test('le même événement envoyé deux fois en même temps ne s\'applique qu\'une fois', async () => {
  const email = 'doublon@example.com';
  const corps = { type: 'membership.activated', timestamp: iso(0), data: { id: 'mem_doublon', status: 'active', product: { id: 'prod_essai' }, user: { email, name: 'Essai Doublon' } } };
  const [a, b] = await Promise.all([recevoirWhop(envoi(corps, 'msg_doublon')), recevoirWhop(envoi(corps, 'msg_doublon'))]);
  const doublons = [a, b].filter((r) => r.corps.doublon === true).length;
  assert.equal(doublons, 1);
  const [{ notifs }] = await q<{ notifs: number }>(
    `select count(*)::int as notifs from notifications nt join users u on u.id = nt.user_id where u.email = $1`, [email]);
  assert.equal(Number(notifs), 1);
});
