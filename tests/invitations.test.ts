// Les liens d'invitation : ce qu'ils ouvrent, leurs places, leur durée, leur arrêt. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { creerInvitation, invitationDuJeton, accepterInvitation, arreterInvitation, fermerAccesEchus, listeInvitations } from '../src/lib/invitations';
import { chiffres } from '../src/lib/metriques';

const membre = async (email: string) => (await q<{ id: string; email: string }>(
  `insert into users (email, unsubscribe_token) values ($1, md5($1)) on conflict (email) do update set email = excluded.email returning id, email`, [email]))[0];
const ouvert = async (email: string) => Boolean((await one<{ ok: boolean }>(
  `select bool_or(i.is_fulfillable) as ok from orders o join order_items i on i.order_uuid = o.uuid where o.email = $1`, [email]))?.ok);

test('un lien ouvre l\'accès offert, une seule fois par personne, sans compter comme revenu', async () => {
  const j = await creerInvitation({ nom: 'Essai', cible: 'espace:tout', titre: 'Tout l\'espace', dureeJours: null, places: null, expireLe: null, par: (await membre('formateur@example.com')).id });
  const inv = (await invitationDuJeton(j))!;
  assert.ok(inv);
  assert.equal(await invitationDuJeton(j.slice(0, -1) + (j.endsWith('a') ? 'b' : 'a')), null);
  const u = await membre('invite@example.com');
  assert.equal(await accepterInvitation(inv, u), 'ok');
  assert.equal(await accepterInvitation(inv, u), 'deja');
  assert.equal(await ouvert(u.email), true);
  assert.equal((await invitationDuJeton(j))!.utilisations, 1);
  const c = await chiffres();
  assert.equal(c.mrr, 0);
  assert.equal(c.revenuTotal, 0);
  assert.ok((await listeInvitations())[0].lien?.endsWith(`/invitation/${j}`));
});

test('les places se comptent, un lien complet ou arrêté n\'ouvre plus rien', async () => {
  const j = await creerInvitation({ nom: 'Deux places', cible: 'espace:tout', titre: 'Tout', dureeJours: null, places: 2, expireLe: null, par: (await membre('formateur@example.com')).id });
  const inv = (await invitationDuJeton(j))!;
  const [a, b, c] = await Promise.all(['p1@example.com', 'p2@example.com', 'p3@example.com'].map(membre));
  const r = await Promise.all([a, b, c].map((u) => accepterInvitation(inv, u)));
  assert.equal(r.filter((x) => x === 'ok').length, 2);
  assert.equal(r.filter((x) => x === 'complete').length, 1);
  await arreterInvitation(inv.id, true);
  assert.equal(await ouvert('p1@example.com') || await ouvert('p2@example.com'), false);
  assert.equal(await accepterInvitation((await invitationDuJeton(j))!, await membre('p4@example.com')), 'arretee');
});

test('un accès de N jours se ferme tout seul à sa date', async () => {
  const j = await creerInvitation({ nom: 'Essai 7 jours', cible: 'espace:tout', titre: 'Tout', dureeJours: 7, places: null, expireLe: null, par: (await membre('formateur@example.com')).id });
  const u = await membre('essai7@example.com');
  assert.equal(await accepterInvitation((await invitationDuJeton(j))!, u), 'ok');
  assert.equal(await ouvert(u.email), true);
  await q(`update orders set expires_at = now() - interval '1 minute' where email = $1`, [u.email]);
  (globalThis as unknown as { __echus?: number }).__echus = 0;
  await fermerAccesEchus();
  assert.equal(await ouvert(u.email), false);
  assert.ok((await one<{ r: Date | null }>(`select access_revoked_at as r from orders where email = $1`, [u.email]))?.r);
});

test('un lien dont la date est passée n\'ouvre plus rien', async () => {
  const j = await creerInvitation({ nom: 'Daté', cible: 'espace:tout', titre: 'Tout', dureeJours: null, places: null, expireLe: new Date(Date.now() + 3600e3), par: (await membre('formateur@example.com')).id });
  await q(`update invitations set expire_le = now() - interval '1 minute' where nom = 'Daté'`);
  assert.equal(await accepterInvitation((await invitationDuJeton(j))!, await membre('tard@example.com')), 'expiree');
});
