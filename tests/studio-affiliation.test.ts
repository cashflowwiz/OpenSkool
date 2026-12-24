// L'affiliation : le calcul des commissions, les remboursements avant et après versement, les versements. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerCommission, ecrireProgramme, PROGRAMME_DEFAUT } from '../src/lib/studio/affiliation/programme';

const pc = (value: number, recurring = true) => ({ type: 'percent' as const, value, recurring });
const fixe = (value: number, recurring = true) => ({ type: 'fixed' as const, value, recurring });

test('chaque ligne suit la règle de son offre, à défaut celle du programme', () => {
  assert.equal(calculerCommission([{ amount_cents: 10000, regle: null }, { amount_cents: 2000, regle: pc(50) }], pc(30), 'initial'), 4000);
});
test('un montant fixe ne dépasse jamais ce qui est encaissé, et rien pour un essai gratuit', () => {
  assert.equal(calculerCommission([{ amount_cents: 500, regle: fixe(20) }], pc(30), 'initial'), 500);
  assert.equal(calculerCommission([{ amount_cents: 0, regle: fixe(20) }], pc(30), 'initial'), 0);
});
test('un renouvellement ne compte que si la règle est récurrente', () => {
  assert.equal(calculerCommission([{ amount_cents: 1000, regle: pc(40, false) }], pc(30), 'renewal'), 0);
  assert.equal(calculerCommission([{ amount_cents: 1000, regle: pc(40) }], pc(30), 'renewal'), 400);
});
test('en plusieurs fois : un pourcentage à chaque échéance, un montant fixe une seule fois', () => {
  assert.equal(calculerCommission([{ amount_cents: 9700, regle: pc(30, false) }], pc(10), 'installment'), 2910);
  assert.equal(calculerCommission([{ amount_cents: 9700, regle: fixe(50) }], pc(10), 'installment'), 0);
});

// ── En base : une vente de 100 $ amenée par un affilié, commission de 30 %, versable après 30 jours ──
import { appliquerSchema, q, one } from '../src/lib/db';
import { effacerContact, enregistrerContact } from '../src/lib/studio/contacts';
import { ajusterCommission, creerCommission, dus, verser } from '../src/lib/studio/affiliation/commissions';

let n = 0;
async function vente(o: { affilie?: string; acheteur?: string; statut?: string; joursAvant?: number } = {}) {
  n += 1;
  const jours = o.joursAvant ?? 40;
  const a = (await enregistrerContact({ email: `affilie${n}@example.com` })).contact;
  const affilie = o.affilie ?? (await one<{ id: string }>(`insert into affiliates (contact_id, code, status) values ($1, $2, $3) returning id`, [a.id, `code-${n}`, o.statut ?? 'active']))!.id;
  const client = o.acheteur === 'soi' ? a.id : (await enregistrerContact({ email: `client${n}@example.com` })).contact.id;
  const s = (await one<{ id: string }>(`insert into sales (contact_id, provider, currency, status, affiliate_id) values ($1,'test','USD','paid',$2) returning id`, [client, affilie]))!.id;
  const i = (await one<{ id: string }>(`insert into sale_items (sale_id, role, title, amount_cents, status) values ($1,'main','Workshop',10000,'paid') returning id`, [s]))!.id;
  const c = (await one<{ id: string }>(`insert into charges (sale_id, amount_cents, currency, status, at) values ($1, 10000, 'USD', 'succeeded', now() - make_interval(days => $2)) returning id`, [s, jours]))!.id;
  await q(`insert into charge_items (charge_id, sale_item_id, amount_cents) values ($1,$2,10000)`, [c, i]);
  return { affilie, charge: c, vente: s };
}
const rembourser = (charge: string, cents: number) => q(`update charges set refunded_cents = $2 where id = $1`, [charge, cents]);
const total = async (affilie: string) => (await one<{ t: number }>(`select coalesce(sum(amount_cents), 0)::int as t from commissions where affiliate_id = $1`, [affilie]))!.t;

test('programme fermé : aucune commission', async () => {
  assert.equal(await creerCommission((await vente()).charge), null);
});
test('une commission par débit, même si l\'événement passe deux fois', async () => {
  await ecrireProgramme({ ...PROGRAMME_DEFAUT, actif: true });
  const v = await vente();
  assert.ok(await creerCommission(v.charge));
  assert.equal(await creerCommission(v.charge), null);
  assert.equal(await total(v.affilie), 3000);
  assert.equal((await dus(v.affilie))[0].du, 3000);
});
test('pas de commission sur ses propres achats, ni pour un affilié bloqué ou pas encore accepté', async () => {
  for (const o of [{ acheteur: 'soi' }, { statut: 'blocked' }, { statut: 'pending' }]) assert.equal(await creerCommission((await vente(o)).charge), null);
});
test('rien n\'est dû avant la fin du délai', async () => {
  const v = await vente({ joursAvant: 5 });
  await creerCommission(v.charge);
  assert.deepEqual(await dus(v.affilie), []);
});
test('remboursée avant le versement, la commission baisse puis s\'annule', async () => {
  const v = await vente();
  await creerCommission(v.charge);
  await rembourser(v.charge, 4000); await ajusterCommission(v.charge); await ajusterCommission(v.charge);
  assert.equal(await total(v.affilie), 1800);
  await rembourser(v.charge, 10000); await ajusterCommission(v.charge);
  assert.equal(await total(v.affilie), 0);
  assert.deepEqual(await dus(v.affilie), []);
});
test('remboursée après le versement, la différence se rattrape sur le suivant, une seule fois', async () => {
  const v = await vente();
  await creerCommission(v.charge);
  assert.equal(await verser(v.affilie, 'USD', 2999, null), 'change');
  assert.equal(await verser(v.affilie, 'USD', 3000, 'PayPal'), 'ok');
  assert.equal(await verser(v.affilie, 'USD', 3000, 'PayPal'), 'change');
  await rembourser(v.charge, 5000); await ajusterCommission(v.charge); await ajusterCommission(v.charge);
  await rembourser(v.charge, 10000); await ajusterCommission(v.charge); await ajusterCommission(v.charge);
  assert.equal(await total(v.affilie), 0);
  assert.deepEqual(await dus(v.affilie), []);
  // Une nouvelle vente paie d'abord la dette.
  const w = await vente({ affilie: v.affilie });
  await creerCommission(w.charge);
  const x = await vente({ affilie: v.affilie });
  await creerCommission(x.charge);
  assert.equal((await dus(v.affilie))[0].du, 3000);
});
test('un litige perdu annule la commission comme un remboursement', async () => {
  const v = await vente();
  await creerCommission(v.charge);
  await q(`update charges set dispute_status = 'lost' where id = $1`, [v.charge]);
  await ajusterCommission(v.charge);
  assert.equal(await total(v.affilie), 0);
});
test('un remboursement arrivé avant la commission compte quand même', async () => {
  const v = await vente();
  await rembourser(v.charge, 10000);
  await creerCommission(v.charge);
  assert.equal(await total(v.affilie), 0);
});
test('effacer un affilié : ses montants restent, sans son nom, son lien ni son adresse de versement', async () => {
  const lire = (affilie: string) => one<{ contact_id: string; code: string; status: string; payout_email: string | null }>(`select contact_id, code, status, payout_email from affiliates where id = $1`, [affilie]);
  const nommer = (affilie: string, code: string) => q(`update affiliates set code = $2, payout_email = 'jane@example.com' where id = $1`, [affilie, code]);
  await ecrireProgramme({ ...PROGRAMME_DEFAUT, actif: true });
  const v = await vente();
  await nommer(v.affilie, 'jane-doe');
  await creerCommission(v.charge);
  await q(`insert into affiliate_sessions (token_hash, affiliate_id, kind, expires_at) values ('jane', $1, 'session', now() + interval '1 day')`, [v.affilie]);
  assert.equal(await effacerContact((await lire(v.affilie))!.contact_id), true);
  const a = (await lire(v.affilie))!;
  assert.deepEqual([a.status, a.payout_email, /jane/.test(a.code), await total(v.affilie)], ['blocked', null, false, 3000]);
  assert.equal(await one(`select 1 from affiliate_sessions where affiliate_id = $1`, [v.affilie]), null);
  // Effacé par une version d'avant : le schéma rejoué termine le travail.
  await nommer(v.affilie, 'jane-doe');
  await appliquerSchema();
  assert.deepEqual([(await lire(v.affilie))!.code, (await lire(v.affilie))!.payout_email], [a.code, null]);
  // Sans rien avoir gagné, il part en entier.
  const w = await vente();
  await effacerContact((await lire(w.affilie))!.contact_id);
  assert.equal(await lire(w.affilie), null);
});
