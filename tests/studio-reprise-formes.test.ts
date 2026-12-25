// Quitter systeme.io quand son API ne répond plus comme sa documentation le dit : rien ne se devine, et tout se dit.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { ecrireReglage } from '../src/lib/reglages';
import { ecrireOutils } from '../src/lib/outils';
import { ouiNon, entier, type Obj } from '../src/lib/studio/reprise/api';
import { bilan, type Bilan } from '../src/lib/studio/reprise/bilan';
import { direEcarts, ecarts, verifier, type Forme } from '../src/lib/studio/reprise/formes';
import { avancer, commencer, confirmer, lePassage } from '../src/lib/studio/reprise/moteur';
import type { Chapitre } from '../src/lib/studio/reprise/phrases';
import { etatEmail, traduireAcces, traduireCode, traduireContact, traduirePhysique, traduirePrix, traduireRythme } from '../src/lib/studio/reprise/traduire';
import { compteEssai, CLE_ESSAI, FauxSysteme, type Compte } from './faux-systeme';

const codes = (p: { notes: { c: string }[] }) => p.notes.map((n) => n.c);

test('un oui, un non ou un nombre se lisent aussi écrits entre guillemets, jamais au hasard', () => {
  assert.deepEqual([true, 1, 'true', false, 0, '0', null, undefined, '', 'no', {}].map(ouiNon), [true, true, true, false, false, false, null, null, null, null, null]);
  assert.deepEqual([12, '12', '-3', '1.5', 1.5, '', null].map(entier), [12, 12, -3, null, null, null, null]);
});

test('dans le doute, personne ne reçoit d\'e-mail et rien ne s\'ouvre', () => {
  const clair = { unsubscribed: false, bounced: false, needsConfirmation: false }, etat = (o: object) => etatEmail({ ...clair, ...o });
  assert.deepEqual([etat({}), etat({ needsConfirmation: true }), etat({ unsubscribed: true, bounced: true }), etat({ bounced: true })], ['active', 'unconfirmed', 'unsubscribed', 'bounced']);
  assert.deepEqual([etat({ unsubscribed: null }), etat({ unsubscribed: 'maybe' }), etat({ bounced: undefined }), etat({ unsubscribed: 'true' }), etatEmail({})], ['unconfirmed', 'unconfirmed', 'unconfirmed', 'unsubscribed', 'unconfirmed']);
  const contact = (o: object) => codes(traduireContact({ id: 1, email: 'a@example.com', ...clair, ...o }, new Map()));
  assert.deepEqual([contact({}), contact({ unsubscribed: null }), contact({ unsubscribed: true, bounced: null })], [[], ['contact_accord'], []]);

  const acces = (o: object) => traduireAcces({ contact: { id: 1, email: 'a@example.com', ...clair }, course: { id: 2 }, accessType: 'full_access', active: true, ...o })!;
  assert.deepEqual([acces({}).ouvrir, acces({ active: null }).ouvrir, acces({ active: undefined }).ouvrir, acces({ accessType: null }).ouvrir], [true, false, false, false]);
});

test('un prix, un code ou un stock illisible ne prend pas la valeur la plus courante', () => {
  const p = (o: object, r: object | null = null) => traduirePrix({ id: 1, name: 'Plan', type: 'subscription', amount: 4900, currency: 'eur', recurringOptions: r && { interval: 'month', intervalCount: 1, trialPeriod: 0, trialInterval: 'day', limitOfPayments: null, ...r }, ...o });
  assert.equal(p({}, {}).data!.type, 'subscription');
  assert.equal(p({}, { trialPeriod: null, trialInterval: null }).data!.trial_days, 0, 'sans essai gratuit');
  for (const x of [p({ type: 'weekly' }, {}), p({ type: null }, {}), p({}, { intervalCount: null }), p({}, { trialPeriod: 'a week' }), p({}, { trialPeriod: 7, trialInterval: null }), p({ type: 'limited_subscription' }, {})]) assert.deepEqual([x.data, codes(x)], [null, ['prix_rythme']]);

  const c = (o: object) => traduireCode({ code: 'spring', innerName: '', discountAmount: 10, discountType: 'percent', expirationDate: null, limitOfUse: null, active: true, ...o });
  assert.deepEqual([c({}).data!.actif, c({ active: undefined }).data!.actif, c({ limitOfUse: 'ten' }).data!.actif, c({ expirationDate: 'soon' }).data!.actif, c({ limitOfUse: '10' }).data!.max], [true, false, false, false, 10]);
  assert.deepEqual([c({ discountType: 'gift' }).data, codes(c({ discountType: 'gift' }))], [null, ['code_valeur']]);
  assert.deepEqual([c({}), c({ limitOfUse: 0 }), c({ expirationDate: 'soon' }), c({ limitOfUse: 0, active: false })].map(codes), [[], ['code_limite'], ['code_limite'], []], 'un code éteint se dit');
  assert.deepEqual(['2027-01-31T12:00:00+01:00', '2027-01-31T11:00:00Z', '2027-01-31T12:00:00', '2027-01-31'].map((expirationDate) => [c({ expirationDate }).data!.expires, c({ expirationDate }).data!.actif]),
    [['2027-01-31T11:00:00.000Z', true], ['2027-01-31T11:00:00.000Z', true], [null, false], [null, false]], 'une fin sans fuseau ne prend pas celui du serveur');

  const stock = (o: object) => traduirePhysique({ id: 1, name: 'Print', currency: 'usd', price: 2500, limitStock: true, stock: 5, productVariants: [], ...o }, 'p1').data.stock;
  assert.deepEqual([stock({}), stock({ limitStock: false }), stock({ limitStock: null }), stock({ stock: null }), stock({ limitStock: null, stock: null })], [5, null, 5, 0, null]);
});

test('un e-mail dont le moment ne se lit pas attend, éteint', () => {
  const r = (o: object) => traduireRythme({ delay: { value: 1, unit: 'day' }, sendAtLocalTime: '09:00', skipWeekdays: ['sunday'], ...o });
  assert.deepEqual([r({}).clair, r({ delay: null }).clair, r({ sendAtLocalTime: null }).clair, r({ sendAtLocalTime: '09:00:00' }).rythme.send_time], [true, true, true, '09:00']);
  for (const o of [{ delay: { value: 1, unit: 'month' } }, { delay: { value: null, unit: 'day' } }, { delay: 'P1D' }, { sendAtLocalTime: '9 am' }, { skipWeekdays: ['Sun'] }, { skipWeekdays: { 1: 'sunday' } }]) assert.equal(r(o).clair, false, JSON.stringify(o));
  assert.equal(traduireRythme('soon').clair, false);
});

test('ce qui n\'a pas la forme attendue se dit en clair, sans fausse alerte', () => {
  const dire = (forme: Forme, ...reponses: Obj[]) => { const x = { c: { phase: 0 } }; verifier(x, forme, reponses); return direEcarts(ecarts((x.c as { formes?: Record<string, number> }).formes)); };
  const code = { id: 1, code: 'A', innerName: null, discountAmount: 10, discountType: 'percent', expirationDate: null, limitOfUse: null, active: true };
  assert.deepEqual(dire('code', code), []);
  assert.deepEqual(dire('code', { ...code, discountType: 'gift', active: 'maybe', id: '1' }), ['Coupon codes (discount type, active)']);
  const { limitOfUse: _l, ...sansLimite } = code, { active: _a, ...sansEtat } = code;
  assert.deepEqual([dire('code', sansLimite), dire('code', sansLimite, code)], [['Coupon codes (limit of use)'], []], 'absent partout, ou de quelques-uns');
  assert.deepEqual(dire('code', sansEtat), ['Coupon codes (active)']);
  // Une API qui n'écrit jamais ses champs vides ne dit rien d'inattendu en les taisant.
  assert.deepEqual(dire('code', { id: 1, code: 'A', discountAmount: 10, discountType: 'percent', active: true }), []);
  assert.deepEqual(dire('membre', { id: 1, community: { id: {} }, contact: null }), ['Community members (community id, contact)']);
  assert.deepEqual(dire('champ', { slug: 1, fieldName: 'x' }), ['Contact fields (slug)']);
  assert.deepEqual(direEcarts(['constructor:id', 'inconnu:id']), []);
});

// ── Le passage entier ───────────────────────────────────────────────────────────────────────────────────────
/** Reprend un compte sur un site vide ; `changer` : ce que l'API répond à la place. */
async function reprendre(c: Compte, chapters: Chapitre[], changer: (chemin: string, corps: Obj) => unknown = (_, corps) => corps): Promise<Bilan> {
  await q(`truncate imports, import_items, contacts, tags, products, sequences, broadcasts cascade`);
  const f = new FauxSysteme(c), servir = f.fetch;
  f.fetch = async (u, o) => { const r = await servir(u, o); return r.ok ? new Response(JSON.stringify(changer(new URL(String(u)).pathname.replace(/^\/api/, ''), await r.json() as Obj)), { status: 200 }) : r; };
  const id = (await commencer({ chapters, agreed_emails: true, agreed_pages: true }))!;
  for (let i = 0; i < 100; i++) {
    await f.pendant(() => avancer(id, f.env, 60_000));
    const p = (await lePassage(id))!;
    if (p.status === 'ready') await confirmer(id); else if (p.status !== 'reading' && p.status !== 'writing') { assert.equal(p.status, 'done'); return bilan(p); }
  }
  throw new Error('Le passage ne finit pas.');
}
const dits = (b: Bilan) => Object.fromEntries(b.manques.flatMap((c) => c.manques.map((m) => [m.code, m.n])));
before(async () => { await ecrireOutils('tout'); await ecrireReglage('SYSTEME_IO_API_KEY', CLE_ESSAI); });

test('une API qui ne dit plus qui s\'est désinscrit ne fait écrire à personne', async () => {
  const c = compteEssai();
  for (const p of c.listes['/contacts']) delete p.unsubscribed;
  const b = await reprendre(c, ['contacts']);
  assert.deepEqual(b.ecarts, ['Contacts (unsubscribed)']);
  // Une adresse en erreur, une autre jamais confirmée, une troisième illisible : les autres ne sont que « pas confirmées ».
  assert.equal(dits(b).contact_accord, c.listes['/contacts'].length - 3);
  assert.deepEqual(await q(`select email_status, count(*)::int as n from contacts group by 1 order by 1`), [{ email_status: 'bounced', n: 1 }, { email_status: 'unconfirmed', n: 124 }]);
  assert.equal((await one<{ n: number }>(`select count(*)::int as n from consents`))!.n, 1, 'aucun accord n\'est inventé');
});

test('une liste qui change de forme est annoncée, pas prise pour une liste vide', async () => {
  const b = await reprendre(compteEssai(), ['courses', 'emails'], (chemin, corps) => (chemin === '/school/courses' ? { data: corps.items } : chemin === '/contacts' ? { items: corps.items } : corps));
  assert.deepEqual(b.refus, ['Courses']);
  assert.deepEqual(b.chapitres.map((c) => [c.chapitre, c.refuse]), [['courses', true], ['emails', false]]);
  const programme = await reprendre(compteEssai(), ['courses'], (chemin, corps) => (chemin === '/school/courses/11/modules-with-lectures' ? { items: { 0: corps.items } } : corps));
  assert.equal(dits(programme).illisible, 1, 'une formation sans son programme n\'arrive pas vide');
});

test('sans fin annoncée, une page pleine en appelle une autre', async () => {
  await reprendre(compteEssai(), ['contacts'], (_, corps) => ({ items: corps.items }));
  assert.equal((await one<{ n: number }>(`select count(*)::int as n from contacts`))!.n, 125);
});

test('une newsletter à qui il manque un tag, un e-mail au rythme inconnu : c\'est dit avant le oui', async () => {
  const c = compteEssai();
  c.listes['/mailing/newsletters/111/excluded-tags'] = [{ id: 77, name: 'Gone' }];
  (c.fiches['/mailing/campaign-steps/101'].activation as Obj).delay = { value: 2, unit: 'fortnight' };
  c.fiches['/mailing/campaign-steps/102'].state = { isActive: true, position: 2 };
  (c.fiches['/mailing/campaign-steps/102'].content as Obj).subject = '';
  const b = await reprendre(c, ['emails']), d = dits(b);
  assert.deepEqual([d.mail_public, d.mail_moment, d.mail_objet, b.ecarts], [1, 1, 1, ['Campaigns (unit)']]);
  assert.deepEqual(await q(`select active from sequence_steps`), [{ active: false }, { active: false }]);
});
