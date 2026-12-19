// Les automatisations et les webhooks sortants : entrer une seule fois, attendre, choisir, sauter, ne rien rejouer,
// ne pas boucler, ne jamais appeler une adresse privée. Base en mémoire.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { q, one } from '../src/lib/db';
import { enregistrerContact, ajouterTag, retirerTag, tagParNom, tagsDuContact, type Contact } from '../src/lib/studio/contacts';
import { ecrireExpediteur, lireExpediteur } from '../src/lib/studio/expediteur';
import { noterOuverture } from '../src/lib/studio/messages/suivi';
import { emettre, lireEvenement } from '../src/lib/studio/evenements';
import { executerTaches } from '../src/lib/studio/taches';
import { ecouter } from '../src/lib/studio/automatisations/ecoute';
import { avancer, essayer, sortir, arreterTous, RAISONS } from '../src/lib/studio/automatisations/moteur';
import { activer, choix, creerAutomatisation, eteindre, enregistrerFil, lireAutomatisation } from '../src/lib/studio/automatisations/donnees';
import { deplacer, dupliquer, enAmont, FIL, suivantes } from '../src/lib/studio/automatisations/arbre';
import { lireEtapes, type Declencheur, type Etape } from '../src/lib/studio/automatisations/modele';
import { prochainCreneau, versUtc } from '../src/lib/studio/automatisations/heures';
import { problemes } from '../src/lib/studio/automatisations/problemes';
import { MODELES } from '../src/lib/studio/automatisations/modeles';
import { estIpPublique, lireAdresse } from '../src/lib/studio/webhooks/adresse';
import { appelerAdresse, AppelRefuse } from '../src/lib/studio/webhooks/appel';
import { creerWebhook, diffuser, essayerWebhook, listeWebhooks, livrer, signer } from '../src/lib/studio/webhooks/webhooks';

let n = 0;
const contact = async (): Promise<Contact> => (await enregistrerContact({ email: `auto${++n}@example.com`, first_name: 'Ana' })).contact;
const tag = async (nom: string): Promise<string> => (await tagParNom(nom)).id;
const ajoute = (tag_id: string): Declencheur => ({ type: 'tag.added', filter: { tag_id } });
const poser = (id: string, tag_id: string): Etape => ({ id, type: 'add_tag', tag_id });

async function automatisation(triggers: Declencheur[], steps: Etape[], o: { reentry?: boolean; active?: boolean } = {}): Promise<string> {
  const id = await creerAutomatisation(`Essai ${++n}`, null);
  await q(`update automations set triggers = $2::text::jsonb, steps = $3::text::jsonb, reentry = $4, active = $5 where id = $1`,
    [id, JSON.stringify(triggers), JSON.stringify(lireEtapes(steps)), o.reentry ?? false, o.active ?? true]);
  return id;
}
async function tourner(): Promise<void> {
  // Un tour de plus tant que des tâches dues en ont ajouté d'autres.
  for (let i = 0; i < 20; i++) if ((await executerTaches()).faites === 0) return;
}
const passages = (a: string, c: string) => q<{ id: string; status: string; raison: string | null; cursor: { step: string | null }; resume_at: string | null }>(
  `select id, status, raison, cursor, resume_at from automation_runs where automation_id = $1 and contact_id = $2 order by started_at`, [a, c]);
const faites = async (run: string) => Object.fromEntries((await q<{ step_id: string; status: string; result: Record<string, unknown>; attempts: number }>(
  `select step_id, status, result, attempts from automation_run_steps where run_id = $1`, [run])).map((s) => [s.step_id, s]));
const aTag = async (c: string, id: string) => (await tagsDuContact(c)).some((t) => t.id === id);
// Fait passer le temps : l'attente en cours de ce passage est échue.
async function echoir(run: string): Promise<void> {
  await q(`update automation_runs set resume_at = now() - interval '1 second' where id = $1`, [run]);
  await q(`update jobs set run_at = now() - interval '1 second' where done_at is null and payload->>'run' = $1`, [run]);
  await tourner();
}
const modifier = (a: string, steps: Etape[]) => q(`update automations set steps = $2::text::jsonb where id = $1`, [a, JSON.stringify(lireEtapes(steps))]);
const attendre = (id: string, days = 1): Etape => ({ id, type: 'wait', mode: 'duration', amount: days, unit: 'days' });

before(async () => { await q(`delete from jobs`); });
// Les e-mails d'essai écrits dans .outbox/ s'en vont avec les essais.
after(() => { if (existsSync('.outbox')) for (const f of readdirSync('.outbox')) if (/auto\d+@example\.com\.json$|33600000900/.test(f)) rmSync(join('.outbox', f)); });

test('un déclencheur ne prend que ce que son filtre vise', async () => {
  const [lead, autre, fait] = [await tag('F-lead'), await tag('F-autre'), await tag('F-fait')];
  const a = await automatisation([ajoute(lead)], [poser('etape1', fait)]);
  const c = await contact();
  await ajouterTag(c.id, { id: autre });
  await tourner();
  assert.equal((await passages(a, c.id)).length, 0);
  await ajouterTag(c.id, { id: lead });
  await tourner();
  const [p] = await passages(a, c.id);
  assert.equal(p.status, 'done');
  assert.equal(await aTag(c.id, fait), true);
});

test('un filtre lit le tunnel, l\'offre d\'un paiement, le lien cliqué et le cours', async () => {
  const c = await contact();
  const offre = (await one<{ id: string }>(`insert into offers (name) values ('Cours') returning id`))!.id;
  const vente = (await one<{ id: string }>(`insert into sales (contact_id, provider, currency, status) values ($1, 'essai', 'USD', 'paid') returning id`, [c.id]))!.id;
  await q(`insert into sale_items (sale_id, offer_id, role, title, amount_cents, status) values ($1, $2, 'main', 'Cours', 4900, 'paid')`, [vente, offre]);
  // Une offre refusée par la banque n'est pas achetée.
  const refusee = (await one<{ id: string }>(`insert into sales (contact_id, provider, currency, status) values ($1, 'essai', 'USD', 'paid') returning id`, [c.id]))!.id;
  await q(`insert into sale_items (sale_id, offer_id, role, title, amount_cents, status) values ($1, $2, 'upsell', 'Cours', 4900, 'failed')`, [refusee, offre]);
  const u = (x: string) => `${x.repeat(8)}-0000-4000-8000-000000000000`;
  const cas: [Declencheur, Parameters<typeof emettre>[1], Record<string, unknown>, Record<string, unknown>][] = [
    [{ type: 'form.submitted', filter: { funnel_id: u('a') } }, 'form.submitted', { funnel_id: u('a'), step_id: u('b') }, { funnel_id: u('c'), step_id: u('b') }],
    [{ type: 'charge.failed', filter: { offer_id: offre } }, 'charge.failed', { sale_id: vente }, { sale_id: refusee }],
    [{ type: 'sale.paid', filter: { offer_id: offre } }, 'sale.paid', { offer_ids: [offre] }, { offer_ids: [u('e')] }],
    [{ type: 'email.clicked', filter: { url: 'example.com/promo' } }, 'email.clicked', { url: 'https://Example.com/promo?x=1' }, { url: 'https://example.com/autre' }],
    [{ type: 'lesson.completed', filter: { course_id: u('f') } }, 'lesson.completed', { course_id: u('f') }, { course_id: u('a') }],
    [{ type: 'contact.updated', filter: { field: 'ville' } }, 'contact.updated', { fields: ['ville'] }, { fields: ['first_name'] }],
  ];
  for (const [d, type, oui, non] of cas) {
    const a = await automatisation([d], [{ id: 'sortie', type: 'exit' }]);
    await emettre(c.id, type, non);
    await tourner();
    assert.equal((await passages(a, c.id)).length, 0, `${type} : ne doit pas entrer`);
    await emettre(c.id, type, oui);
    await tourner();
    assert.equal((await passages(a, c.id)).length, 1, `${type} : doit entrer`);
  }
});

test('le même événement rejoué ne crée pas deux passages, même quand la rentrée est permise', async () => {
  const t = await tag('R-go');
  const a = await automatisation([ajoute(t)], [attendre('attente1')], { reentry: true });
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const e = (await one<{ id: number }>(`select id from events where contact_id = $1 and type = 'tag.added'`, [c.id]))!;
  const ev = (await lireEvenement(Number(e.id)))!;
  await ecouter(ev);
  assert.equal((await passages(a, c.id)).length, 1);
  await echoir((await passages(a, c.id))[0].id);
  assert.equal((await passages(a, c.id))[0].status, 'done');
  await ecouter(ev);
  await tourner();
  assert.equal((await passages(a, c.id)).length, 1);
});

test('la rentrée : jamais pendant, jamais après si elle est interdite, une fois sorti si elle est permise', async () => {
  const t = await tag('E-go');
  const une = await automatisation([ajoute(t)], [attendre('attente1')]);
  const plusieurs = await automatisation([ajoute(t)], [attendre('attente1')], { reentry: true });
  const c = await contact();
  const declencher = async () => { await retirerTag(c.id, t); await ajouterTag(c.id, { id: t }); await tourner(); };
  await declencher();
  await declencher(); // pendant l'attente : ignoré
  assert.equal((await passages(une, c.id)).length, 1);
  assert.equal((await passages(plusieurs, c.id)).length, 1);
  // Arrivé pendant le passage mais lu après sa fin : ne compte pas non plus.
  const pendant = await one<{ id: number }>(`select max(id) as id from events where contact_id = $1 and type = 'tag.added'`, [c.id]);
  await echoir((await passages(une, c.id))[0].id);
  await echoir((await passages(plusieurs, c.id))[0].id);
  await ecouter((await lireEvenement(Number(pendant!.id)))!);
  assert.equal((await passages(plusieurs, c.id)).length, 1);
  await declencher();
  assert.equal((await passages(une, c.id)).length, 1);
  assert.equal((await passages(plusieurs, c.id)).length, 2);
});

test('une attente tient, puis reprend une seule fois même si la tâche est rejouée', async () => {
  const [t, apres] = [await tag('W-go'), await tag('W-apres')];
  const a = await automatisation([ajoute(t)], [attendre('attente1', 2), poser('suite1', apres), attendre('attente2', 30)]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const [p] = await passages(a, c.id);
  assert.equal(p.status, 'waiting');
  const dans = (new Date(p.resume_at!).getTime() - Date.now()) / 86400e3;
  assert.ok(dans > 1.99 && dans <= 2);
  await avancer(p.id); // trop tôt
  assert.equal(await aTag(c.id, apres), false);
  await echoir(p.id);
  assert.equal(await aTag(c.id, apres), true);
  await retirerTag(c.id, apres);
  await avancer(p.id); await avancer(p.id);
  assert.equal(await aTag(c.id, apres), false);
  assert.equal((await faites(p.id)).suite1.attempts, 1);
  assert.equal((await passages(a, c.id))[0].cursor.step, 'attente2');
});

test('attendre un événement : il arrive, ou le délai passe', async () => {
  const [t, cible, oui] = [await tag('V-go'), await tag('V-cible'), await tag('V-oui')];
  const fil = (on_timeout: 'continue' | 'exit'): Etape[] => [{ id: 'attente1', type: 'wait', mode: 'event', event: ajoute(cible), amount: 3, unit: 'days', on_timeout }, poser('suite1', oui)];
  const a = await automatisation([ajoute(t)], fil('continue'));
  const b = await automatisation([ajoute(t)], fil('exit'));
  const [c1, c2] = [await contact(), await contact()];
  for (const c of [c1, c2]) await ajouterTag(c.id, { id: t });
  await tourner();
  await ajouterTag(c1.id, { id: cible });
  await tourner();
  const [p1] = await passages(a, c1.id);
  assert.equal(p1.status, 'done');
  assert.equal((await faites(p1.id)).attente1.result.by, 'event');
  const [pa] = await passages(a, c2.id), [pb] = await passages(b, c2.id);
  assert.equal(pa.status, 'waiting');
  await echoir(pb.id);
  const [finB] = await passages(b, c2.id);
  assert.deepEqual([finB.status, finB.raison], ['done', RAISONS.delai]);
  assert.equal(await aTag(c2.id, oui), false);
  await echoir(pa.id);
  assert.equal((await faites(pa.id)).attente1.result.by, 'timeout');
  assert.equal(await aTag(c2.id, oui), true);
});

test('des branches imbriquées : toutes ou au moins une, puis le fil reprend après', async () => {
  const [t, vip, x, y, fin] = [await tag('B-go'), await tag('B-vip'), await tag('B-x'), await tag('B-y'), await tag('B-fin')];
  const a = await automatisation([ajoute(t)], [
    { id: 'si0001', type: 'if', match: 'all', conditions: [{ type: 'field', not: false, field: 'first_name', op: 'equals', value: 'ana' }, { type: 'tag', not: true, tag_id: fin }],
      yes: [{ id: 'si0002', type: 'if', match: 'any', conditions: [{ type: 'tag', not: false, tag_id: vip }, { type: 'field', not: false, field: 'email', op: 'contains', value: 'nulle-part' }], yes: [poser('poseix', x)], no: [poser('posey1', y)] }],
      no: [] },
    poser('posefin', fin),
  ]);
  const [c1, c2] = [await contact(), await contact()];
  await ajouterTag(c1.id, { id: vip });
  for (const c of [c1, c2]) await ajouterTag(c.id, { id: t });
  await tourner();
  assert.deepEqual([await aTag(c1.id, x), await aTag(c1.id, y), await aTag(c1.id, fin)], [true, false, true]);
  assert.deepEqual([await aTag(c2.id, x), await aTag(c2.id, y), await aTag(c2.id, fin)], [false, true, true]);
  const [p] = await passages(a, c1.id);
  assert.equal((await faites(p.id)).si0002.result.branch, 'yes');
});

test('un objectif atteint fait sauter le contact, où qu\'il en soit avant, jamais depuis l\'autre branche ni après', async () => {
  const [t, achat, relance, merci] = [await tag('O-go'), await tag('O-achat'), await tag('O-relance'), await tag('O-merci')];
  const fil: Etape[] = [
    { id: 'si0001', type: 'if', match: 'all', conditions: [{ type: 'tag', not: false, tag_id: t }], yes: [attendre('attente1', 5), poser('relance1', relance)], no: [attendre('attente2')] },
    { id: 'objectif', type: 'goal', events: [ajoute(achat)], otherwise: 'exit' },
    poser('merci1', merci),
  ];
  const a = await automatisation([ajoute(t)], fil);
  const [c1, c2] = [await contact(), await contact()];
  for (const c of [c1, c2]) await ajouterTag(c.id, { id: t });
  await tourner();
  await ajouterTag(c1.id, { id: achat });
  await tourner();
  const [p1] = await passages(a, c1.id);
  assert.equal(p1.status, 'done');
  assert.deepEqual([await aTag(c1.id, relance), await aTag(c1.id, merci)], [false, true]);
  const [p2] = await passages(a, c2.id);
  await echoir(p2.id);
  const [fin2] = await passages(a, c2.id);
  assert.deepEqual([fin2.status, fin2.raison], ['done', RAISONS.objectif]);
  assert.deepEqual([await aTag(c2.id, relance), await aTag(c2.id, merci)], [true, false]);
  assert.equal(enAmont(fil, 'attente1', 'objectif'), true);
  assert.equal(enAmont(fil, 'merci1', 'objectif'), false);
  assert.equal(enAmont([{ ...fil[0], type: 'if', no: [fil[1]] } as Etape], 'attente1', 'objectif'), false);
});

test('une modification en cours de route ne perd ni ne rejoue personne', async () => {
  const [t, un, deux, trois] = [await tag('M-go'), await tag('M-un'), await tag('M-deux'), await tag('M-trois')];
  const a = await automatisation([ajoute(t)], [poser('poseun', un), attendre('attente1', 10), poser('posedeux', deux)]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const [p] = await passages(a, c.id);
  const prevu = p.resume_at;
  await retirerTag(c.id, un);
  // L'attente est supprimée, une étape s'ajoute, la première passe derrière lui.
  await modifier(a, [poser('posedeux', deux), poser('posetrois', trois), poser('poseun', un)]);
  await avancer(p.id);
  const [toujours] = await passages(a, c.id);
  assert.equal(toujours.status, 'waiting'); // la date prévue est tenue : supprimer une attente ne fait pas tout partir
  assert.equal(new Date(toujours.resume_at!).getTime(), new Date(prevu!).getTime());
  await echoir(p.id);
  assert.deepEqual([await aTag(c.id, deux), await aTag(c.id, trois)], [true, true]);
  assert.equal(await aTag(c.id, un), false); // déjà faite dans ce passage : pas rejouée
  assert.equal((await passages(a, c.id))[0].status, 'done');
});

test('modifier une attente ne change que les suivants', async () => {
  const t = await tag('M2-go');
  const a = await automatisation([ajoute(t)], [attendre('attente1', 10)]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  await modifier(a, [attendre('attente1', 1)]);
  const [p] = await passages(a, c.id);
  await avancer(p.id);
  const jours = (new Date((await passages(a, c.id))[0].resume_at!).getTime() - Date.now()) / 86400e3;
  assert.ok(jours > 9.9);
});

test('une boucle entre deux automatisations est coupée', async () => {
  const [ping, pong] = [await tag('L-ping'), await tag('L-pong')];
  const bascule = (de: string, vers: string): Etape[] => [{ id: 'retirer', type: 'remove_tag', tag_id: de }, { id: 'ajouter', type: 'add_tag', tag_id: vers }];
  const a = await automatisation([ajoute(ping)], bascule(ping, pong), { reentry: true });
  const b = await automatisation([ajoute(pong)], bascule(pong, ping), { reentry: true });
  const c = await contact();
  await ajouterTag(c.id, { id: ping });
  await tourner();
  const pa = await passages(a, c.id), pb = await passages(b, c.id);
  assert.deepEqual(pa.map((p) => p.status), ['done', 'stopped']);
  assert.equal(pa[1].raison, RAISONS.boucle);
  assert.equal(pb.length, 1);
});

test('une automatisation qui se redéclenche elle-même ne repart pas', async () => {
  const t = await tag('S-go');
  const a = await automatisation([ajoute(t)], [{ id: 'retirer', type: 'remove_tag', tag_id: t }, { id: 'ajouter', type: 'add_tag', tag_id: t }], { reentry: true });
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  assert.equal((await passages(a, c.id)).length, 1);
});

test('commencer une autre automatisation, sans relancer celle d\'où l\'on vient', async () => {
  const [t, fait] = [await tag('C-go'), await tag('C-fait')];
  const autre = await automatisation([], [poser('posefait', fait)], { reentry: true });
  const a = await automatisation([ajoute(t)], [{ id: 'lancer', type: 'start_automation', automation_id: autre }], { reentry: true });
  await modifier(autre, [poser('posefait', fait), attendre('attente1'), { id: 'retour', type: 'start_automation', automation_id: a }]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  assert.equal(await aTag(c.id, fait), true);
  const [p] = await passages(autre, c.id);
  await echoir(p.id);
  const pa = await passages(a, c.id);
  assert.deepEqual(pa.map((x) => x.raison), [null, RAISONS.boucle]);
});

test('éteindre met en pause, rallumer fait reprendre, arrêter est un choix à part', async () => {
  const [t, fin, cible] = [await tag('P-go'), await tag('P-fin'), await tag('P-cible')];
  const a = await automatisation([ajoute(t)], [{ id: 'attente1', type: 'wait', mode: 'event', event: ajoute(cible), amount: 1, unit: 'days', on_timeout: 'continue' }, poser('posefin', fin)]);
  const [c1, c2, c3] = [await contact(), await contact(), await contact()];
  for (const c of [c1, c2, c3]) await ajouterTag(c.id, { id: t });
  await tourner();
  await eteindre(a);
  await ajouterTag(c1.id, { id: cible }); // l'événement arrive pendant la pause
  await tourner();
  await echoir((await passages(a, c2.id))[0].id); // l'heure passe pendant la pause
  for (const c of [c1, c2]) {
    assert.equal((await passages(a, c.id))[0].status, 'waiting');
    assert.equal(await aTag(c.id, fin), false);
  }
  const c4 = await contact();
  await ajouterTag(c4.id, { id: t });
  await tourner();
  assert.equal((await passages(a, c4.id)).length, 0);
  assert.deepEqual(await activer(a), {});
  await tourner();
  for (const c of [c1, c2]) assert.equal(await aTag(c.id, fin), true);
  assert.equal((await passages(a, c3.id))[0].status, 'waiting');
  assert.equal(await arreterTous(a), 1);
  assert.deepEqual((await passages(a, c3.id)).map((p) => [p.status, p.raison]), [['stopped', RAISONS.arretes]]);
});

test('un contact supprimé s\'arrête, un contact sorti à la main aussi', async () => {
  const [t, fin] = [await tag('D-go'), await tag('D-fin')];
  const a = await automatisation([ajoute(t)], [attendre('attente1'), poser('posefin', fin)]);
  const [c1, c2] = [await contact(), await contact()];
  for (const c of [c1, c2]) await ajouterTag(c.id, { id: t });
  await tourner();
  await q(`update contacts set deleted_at = now() where id = $1`, [c1.id]);
  await echoir((await passages(a, c1.id))[0].id);
  assert.deepEqual((await passages(a, c1.id)).map((p) => [p.status, p.raison]), [['stopped', RAISONS.supprime]]);
  const [p2] = await passages(a, c2.id);
  assert.equal(await sortir(p2.id), true);
  assert.equal(await sortir(p2.id), false);
  await echoir(p2.id);
  assert.equal(await aTag(c2.id, fin), false);
  assert.equal((await passages(a, c2.id))[0].raison, RAISONS.sorti);
});

test('un appel interrompu en plein vol ne repart pas, une étape qui échoue n\'arrête pas la suite', async () => {
  const [t, fin, perdu] = [await tag('I-go'), await tag('I-fin'), await tag('I-perdu')];
  const a = await automatisation([ajoute(t)], [attendre('attente1'), { id: 'appel1', type: 'call_url', url: 'https://example.com/x' }, { id: 'perdu1', type: 'add_tag', tag_id: perdu }, poser('posefin', fin)]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  await q(`delete from tags where id = $1`, [perdu]);
  const [p] = await passages(a, c.id);
  await q(`insert into automation_run_steps (run_id, step_id, type, status) values ($1, 'appel1', 'call_url', 'started')`, [p.id]);
  await echoir(p.id);
  const f = await faites(p.id);
  assert.equal(f.appel1.status, 'failed');
  assert.equal(f.appel1.attempts, 1);
  assert.equal(f.perdu1.status, 'failed');
  assert.equal(await aTag(c.id, fin), true);
});

test('un appel vers une adresse privée est refusé sans être réessayé', async () => {
  const t = await tag('A-go');
  const a = await automatisation([ajoute(t)], [{ id: 'appel1', type: 'call_url', url: 'https://169.254.169.254/latest' }]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const [p] = await passages(a, c.id);
  assert.equal(p.status, 'done');
  assert.match(String((await faites(p.id)).appel1.result.reason), /private or local/);
});

test('un champ se remplit selon son type et prévient une seule fois', async () => {
  await q(`insert into contact_fields (key, label, type) values ('age', 'Age', 'number') on conflict do nothing`);
  const t = await tag('H-go');
  const a = await automatisation([ajoute(t)], [{ id: 'champ1', type: 'set_field', field: 'age', value: '42' }, { id: 'champ2', type: 'set_field', field: 'age', value: 'vieux' }, { id: 'champ3', type: 'set_field', field: 'last_name', value: 'Diaz' }]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const r = await one<{ fields: { age: number }; last_name: string }>(`select fields, last_name from contacts where id = $1`, [c.id]);
  assert.equal(r!.fields.age, 42);
  assert.equal(r!.last_name, 'Diaz');
  assert.equal((await faites((await passages(a, c.id))[0].id)).champ2.status, 'failed');
});

test('donner un cours n\'ouvre l\'accès qu\'une fois', async () => {
  const cours = (await one<{ id: string }>(`insert into products (slug, title, published) values ('essai-auto', 'Essai', true) returning id`))!.id;
  const t = await tag('G-go');
  await automatisation([ajoute(t)], [{ id: 'cours1', type: 'give_course', course_id: cours, welcome: false }, { id: 'cours2', type: 'give_course', course_id: cours, welcome: false }]);
  const c = await contact();
  await ajouterTag(c.id, { id: t });
  await tourner();
  const ev = await q(`select 1 from events where contact_id = $1 and type = 'course.access_granted'`, [c.id]);
  assert.equal(ev.length, 1);
  const o = await q(`select 1 from order_items i join orders o on o.uuid = i.order_uuid where o.email = $1 and i.product_uuid = $2`, [c.email, `formation:${cours}`]);
  assert.ok(o.length >= 1);
});

test('un essai traverse tout sans attendre, même éteinte, et n\'entre pas dans les chiffres', async () => {
  const [t, fin] = [await tag('T-go'), await tag('T-fin')];
  const a = await automatisation([ajoute(t)], [attendre('attente1', 30), poser('posefin', fin)], { active: false });
  const c = await contact();
  const p = await essayer(a, c);
  assert.ok(p);
  assert.equal(await aTag(c.id, fin), true);
  assert.equal((await faites(p)).attente1.result.by, 'test');
  await activer(a);
  await ajouterTag(c.id, { id: t });
  await tourner();
  assert.equal((await q(`select 1 from automation_runs where automation_id = $1 and contact_id = $2 and not essai`, [a, c.id])).length, 1);
});

test('un e-mail part une seule fois, et la suite sait s\'il a été ouvert', async () => {
  await ecrireExpediteur({ ...(await lireExpediteur()), adresse_postale: '1 Example Street, Example City' });
  const [t, lu, pas] = [await tag('M-go'), await tag('M-lu'), await tag('M-pas')];
  const a = await automatisation([ajoute(t)], [
    { id: 'email1', type: 'send_email', subject: 'Hello {{first_name}}', preview: '', body_md: 'Hi' },
    attendre('attente1', 2),
    { id: 'siouvert', type: 'if', match: 'all', conditions: [{ type: 'opened', not: false, email_step: 'email1' }], yes: [poser('poselu', lu)], no: [poser('posepas', pas)] },
  ]);
  const [ouvre, ignore] = [await contact(), await contact()];
  for (const c of [ouvre, ignore]) { await q(`update contacts set email_status = 'active' where id = $1`, [c.id]); await ajouterTag(c.id, { id: t }); }
  await tourner();
  const envois = await q<{ id: string; contact_id: string; subject: string; kind: string; ref_id: string }>(`select id, contact_id, subject, kind, ref_id from messages_out where ref_id = $1`, [a]);
  assert.equal(envois.length, 2);
  assert.ok(envois.every((m) => m.kind === 'automation' && m.subject === 'Hello Ana'));
  await noterOuverture(envois.find((m) => m.contact_id === ouvre.id)!.id);
  for (const c of [ouvre, ignore]) await echoir((await passages(a, c.id))[0].id);
  assert.deepEqual([await aTag(ouvre.id, lu), await aTag(ouvre.id, pas)], [true, false]);
  assert.deepEqual([await aTag(ignore.id, lu), await aTag(ignore.id, pas)], [false, true]);
  assert.equal((await q(`select 1 from messages_out where ref_id = $1`, [a])).length, 2);
});

test('SMS, séquence et message à l\'équipe : chacun une fois, et un SMS sans accord est passé', async () => {
  const t = await tag('A-go');
  const sequence = (await one<{ id: string }>(`insert into sequences (name) values ('Suivi') returning id`))!.id;
  await q(`insert into sequence_steps (sequence_id, position, channel, delay_minutes, subject, body_md) values ($1, 0, 'email', 1440, 'Plus tard', 'x')`, [sequence]);
  const a = await automatisation([ajoute(t)], [
    { id: 'smsaaaa', type: 'send_sms', body: 'Hi {{first_name}}' },
    { id: 'entrerr', type: 'enroll_sequence', sequence_id: sequence },
    { id: 'encoree', type: 'enroll_sequence', sequence_id: sequence },
    { id: 'equipee', type: 'notify_team', to: 'auto900@example.com, auto901@example.com', subject: 'New lead {{first_name}}', body: '{{email}}' },
    attendre('attente1'),
    { id: 'sortirr', type: 'leave_sequence', sequence_id: sequence },
  ]);
  const [oui, non] = [await contact(), await contact()];
  await q(`update contacts set email_status = 'active', phone = '+33600000900', sms_status = 'opted_in' where id = $1`, [oui.id]);
  await q(`update contacts set email_status = 'active', phone = '+33600000901' where id = $1`, [non.id]);
  for (const c of [oui, non]) await ajouterTag(c.id, { id: t });
  await tourner();
  const inscrit = async (c: string) => (await one<{ status: string }>(`select status from sequence_enrollments where contact_id = $1 and sequence_id = $2`, [c, sequence]))?.status;
  const [p, r] = [(await passages(a, oui.id))[0], (await passages(a, non.id))[0]];
  const [f, g] = [await faites(p.id), await faites(r.id)];
  assert.deepEqual([f.smsaaaa.status, f.entrerr.status, f.encoree.status, f.equipee.status], ['done', 'done', 'skipped', 'done']);
  assert.equal(g.smsaaaa.status, 'skipped');
  assert.match(String(g.smsaaaa.result.reason), /not agreed/i);
  assert.equal((await q(`select 1 from messages_out where contact_id = $1 and channel = 'sms' and status <> 'skipped'`, [oui.id])).length, 1);
  assert.equal(await inscrit(oui.id), 'active');
  await echoir(p.id);
  assert.equal(await inscrit(oui.id), 'stopped');
  assert.equal((await passages(a, oui.id))[0].status, 'done');
});

test('ce que le navigateur envoie est borné et relu', () => {
  const faux = (v: unknown) => assert.throws(() => lireEtapes(v));
  faux('rien');
  faux([{ id: 'etape1', type: 'inconnue' }]);
  faux([{ id: '../x', type: 'exit' }]);
  faux([{ id: 'etape1', type: 'exit' }, { id: 'etape1', type: 'exit' }]);
  faux([{ id: 'etape1', type: 'wait', mode: 'duration', amount: -1, unit: 'days' }]);
  faux([{ id: 'etape1', type: 'wait', mode: 'duration', amount: 5000, unit: 'weeks' }]);
  faux([{ id: 'etape1', type: 'add_tag', tag_id: "'; drop table tags" }]);
  faux([{ id: 'etape1', type: 'send_email', subject: 'x'.repeat(201) }]);
  faux(Array.from({ length: 101 }, (_, i) => ({ id: `etape${i + 100}`, type: 'exit' })));
  const nid = (p: number): unknown => ({ id: `niveau${p}`, type: 'if', conditions: [], yes: p ? [nid(p - 1)] : [], no: [] });
  assert.equal(lireEtapes([nid(4)]).length, 1);
  faux([nid(6)]);
  const [e] = lireEtapes([{ id: 'etape1', type: 'send_sms', body: 'Hi', secret: 'x', kind: 'transactional' }]);
  assert.deepEqual(e, { id: 'etape1', type: 'send_sms', body: 'Hi' });
});

test('les erreurs se voient avant d\'activer, et une automatisation allumée ne s\'enregistre pas cassée', async () => {
  const t = await tag('X-go');
  const id = await creerAutomatisation('À corriger', null);
  assert.equal((await activer(id)).problemes?.length, 2);
  const triggers = [ajoute(t)];
  const r = await enregistrerFil(id, 1, { triggers, steps: [{ id: 'email1', type: 'send_email', subject: '', body_md: 'Hi' }] });
  assert.ok('version' in r && r.version === 2);
  // Sans adresse postale, aucun e-mail de marketing ne part : ça se dit avant d'allumer.
  await ecrireExpediteur({ ...(await lireExpediteur()), adresse_postale: '' });
  assert.match((await activer(id)).problemes!.map((p) => p.message).join(' '), /^Add a subject\. Add your postal address/);
  await ecrireExpediteur({ ...(await lireExpediteur()), adresse_postale: '1 Example Street, Example City' });
  assert.deepEqual((await activer(id)).problemes, [{ etape: 'email1', message: 'Add a subject.' }]);
  assert.ok('erreur' in (await enregistrerFil(id, 1, { triggers, steps: [] }))); // une autre fenêtre a déjà enregistré
  await enregistrerFil(id, 2, { triggers, steps: [{ id: 'email1', type: 'send_email', subject: 'Hello', body_md: 'Hi' }] });
  assert.deepEqual(await activer(id), {});
  const casse = await enregistrerFil(id, 3, { triggers, steps: [{ id: 'email1', type: 'send_email', subject: '', body_md: 'Hi' }] });
  assert.ok('erreur' in casse && casse.problemes?.length === 1);
  await q(`delete from tags where id = $1`, [t]);
  const a = (await lireAutomatisation(id))!;
  assert.match(problemes(a, await choix(), 'UTC')[0].message, /tag was deleted/);
});

test('les modèles se relisent sans rien perdre et n\'ont à corriger que le choix d\'une offre', async () => {
  const c = await choix();
  for (const m of MODELES) {
    const { triggers, steps } = m.faire();
    assert.deepEqual(JSON.parse(JSON.stringify(lireEtapes(steps))), JSON.parse(JSON.stringify(steps)), m.id);
    assert.deepEqual(problemes({ id: 'x', triggers, steps }, c, 'UTC').map((p) => p.message), m.id === 'declined-upsell' ? ['Choose an offer.'] : [], m.id);
  }
});

test('déplacer garde l\'identifiant, dupliquer en donne un neuf et suit l\'e-mail copié', () => {
  const si: Etape = { id: 'si0001', type: 'if', match: 'all', conditions: [{ type: 'opened', not: false, email_step: 'email1' }], yes: [{ id: 'email1', type: 'send_email', subject: 'A', preview: '', body_md: 'x' }], no: [] };
  const fil: Etape[] = [poser('etape1', ''), si, { id: 'sortie', type: 'exit' }];
  assert.deepEqual(deplacer(fil, 'etape1', { parent: 'si0001', branche: 'no' }, 0).map((e) => e.id), ['si0001', 'sortie']);
  assert.deepEqual(deplacer(fil, 'etape1', FIL, 3).map((e) => e.id), ['si0001', 'sortie', 'etape1']);
  assert.equal(deplacer(fil, 'si0001', { parent: 'si0001', branche: 'yes' }, 0), fil);
  assert.deepEqual(suivantes(fil, 'email1'), ['sortie']);
  const copie = dupliquer(fil, 'si0001')!.etapes[2] as typeof si;
  assert.notEqual(copie.id, 'si0001');
  assert.notEqual(copie.yes[0].id, 'email1');
  assert.equal((copie.conditions[0] as { email_step: string }).email_step, copie.yes[0].id);
});

test('les heures se comptent dans le fuseau du site, changement d\'heure compris', () => {
  assert.equal(versUtc('2027-01-15T09:00', 'Europe/Paris').toISOString(), '2027-01-15T08:00:00.000Z');
  assert.equal(versUtc('2027-07-15T09:00', 'Europe/Paris').toISOString(), '2027-07-15T07:00:00.000Z');
  assert.equal(versUtc('2027-07-15T09:00', 'America/New_York').toISOString(), '2027-07-15T13:00:00.000Z');
  // Samedi 27 mars 2027, 12 h à Paris ; l'heure change dans la nuit.
  const samedi = new Date('2027-03-27T11:00:00Z');
  assert.equal(prochainCreneau([1], '09:00', 'Europe/Paris', samedi)!.toISOString(), '2027-03-29T07:00:00.000Z');
  assert.equal(prochainCreneau([6], '09:00', 'Europe/Paris', samedi)!.toISOString(), '2027-04-03T07:00:00.000Z');
  assert.equal(prochainCreneau([6], '13:00', 'Europe/Paris', samedi)!.toISOString(), '2027-03-27T12:00:00.000Z');
});

// ── Appels sortants ─────────────────────────────────────────────────────────────────────────────────────────
test('les adresses privées, locales ou masquées sont refusées', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'n\'importe quoi', '1.2.3']) {
    assert.equal(estIpPublique(ip), false, ip);
  }
  for (const ip of ['8.8.8.8', '93.184.215.14', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(estIpPublique(ip), true, ip);
  for (const u of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://intranet/', 'https://api.internal/', 'https://localhost./', 'https://a:b@example.com/', 'ftp://example.com', 'javascript:1', '', 12]) {
    assert.ok('erreur' in lireAdresse(u), String(u));
  }
  assert.deepEqual(lireAdresse(' https://example.com/hook?x=1#y '), { url: 'https://example.com/hook?x=1' });
});

test('un nom public qui mène à une adresse privée est refusé au moment de l\'appel', async () => {
  const mele = async () => [{ address: '93.184.215.14', family: 4 }, { address: '10.0.0.5', family: 4 }];
  await assert.rejects(appelerAdresse('https://hook.example.com/', '{}', {}, { resoudre: async () => [{ address: '127.0.0.1', family: 4 }] }), AppelRefuse);
  await assert.rejects(appelerAdresse('https://hook.example.com/', '{}', {}, { resoudre: mele }), AppelRefuse);
  await assert.rejects(appelerAdresse('https://192.168.0.1/', '{}'), AppelRefuse);
});

test('un vrai appel https : contenu, redirections contrôlées, délai', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'studio-https-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=hook.example.com', '-addext', 'subjectAltName=DNS:hook.example.com',
    '-keyout', join(dossier, 'cle.pem'), '-out', join(dossier, 'cert.pem')], { stdio: 'ignore' });
  const cert = readFileSync(join(dossier, 'cert.pem'), 'utf8');
  const recus: { url: string; methode: string; corps: string; id?: string }[] = [];
  const srv = createServer({ key: readFileSync(join(dossier, 'cle.pem')), cert }, (req, res) => {
    let corps = '';
    req.on('data', (d) => { corps += d; });
    req.on('end', () => {
      recus.push({ url: req.url!, methode: req.method!, corps, id: req.headers['webhook-id'] as string });
      if (req.url === '/interne') { res.writeHead(302, { Location: 'https://127.0.0.2/secret' }).end(); return; }
      if (req.url === '/ailleurs') { res.writeHead(307, { Location: '/recu' }).end(); return; }
      if (req.url === '/clair') { res.writeHead(302, { Location: 'http://hook.example.com/' }).end(); return; }
      if (req.url === '/boucle') { res.writeHead(302, { Location: '/boucle' }).end(); return; }
      if (req.url === '/lent') return;
      res.writeHead(200).end('ok');
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  // Seul ce serveur d'essai est permis : 127.0.0.2, lui, reste une adresse privée.
  const reseau = { resoudre: async () => [{ address: '127.0.0.1', family: 4 }], permettre: (ip: string) => ip === '127.0.0.1', ca: cert };
  const base = `https://hook.example.com:${port}`;
  try {
    assert.equal((await appelerAdresse(`${base}/recu`, '{"a":"é"}', { 'webhook-id': 'x1' }, reseau)).statut, 200);
    assert.deepEqual(recus.at(-1), { url: '/recu', methode: 'POST', corps: '{"a":"é"}', id: 'x1' });
    assert.equal((await appelerAdresse(`${base}/ailleurs`, '{}', {}, reseau)).statut, 200);
    assert.equal(recus.at(-1)!.methode, 'POST');
    await assert.rejects(appelerAdresse(`${base}/interne`, '{}', {}, reseau), AppelRefuse);
    await assert.rejects(appelerAdresse(`${base}/clair`, '{}', {}, reseau), AppelRefuse);
    await assert.rejects(appelerAdresse(`${base}/boucle`, '{}', {}, reseau), /Too many redirects/);
    await assert.rejects(appelerAdresse(`${base}/lent`, '{}', {}, { ...reseau, delaiMs: 300 }), /No answer/);
    await assert.rejects(appelerAdresse(`${base}/recu`, '{}', {}, { ...reseau, ca: undefined }), /certificate is not valid/);
  } finally {
    srv.closeAllConnections();
    srv.close();
    rmSync(dossier, { recursive: true, force: true });
  }
});

test('un webhook reçoit ses événements une fois, signés, et se reprend en cas d\'échec', async () => {
  const w = await creerWebhook('https://example.com/hook', ['tag.added', 'inconnu']);
  assert.ok('secret' in w);
  assert.match(w.secret, /^whsec_/);
  const range = await one<{ secret_chiffre: string; events: string[] }>(`select secret_chiffre, events from webhooks where id = $1`, [w.id]);
  assert.equal(range!.secret_chiffre.includes(w.secret.slice(6, 20)), false);
  assert.deepEqual(range!.events, ['tag.added']);

  const c = await contact();
  const t = await tag('K-lead');
  await ajouterTag(c.id, { id: t });
  const e = (await lireEvenement(Number((await one<{ id: number }>(`select max(id) as id from events where contact_id = $1`, [c.id]))!.id)))!;
  await diffuser(e); await diffuser(e);
  const ls = await q<{ id: string }>(`select id from webhook_deliveries where webhook_id = $1`, [w.id]);
  assert.equal(ls.length, 1);

  const vus: { corps: string; entetes: Record<string, string> }[] = [];
  let statut = 500;
  const appel = async (_: string, corps: string, entetes: Record<string, string>) => { vus.push({ corps, entetes }); return { statut, ms: 1 }; };
  await assert.rejects(livrer(ls[0].id, appel), /answered 500/);
  assert.equal((await listeWebhooks())[0].livraisons[0].status, 'retrying');
  statut = 204;
  await livrer(ls[0].id, appel);
  await livrer(ls[0].id, appel); // déjà livré : rien ne repart
  assert.equal(vus.length, 2);
  const [l] = (await listeWebhooks())[0].livraisons;
  assert.deepEqual([l.status, l.attempts, l.http_status, l.error], ['delivered', 2, 204, null]);

  const { corps, entetes } = vus[1];
  const attendu = createHmac('sha256', Buffer.from(w.secret.slice(6), 'base64')).update(`${entetes['webhook-id']}.${entetes['webhook-timestamp']}.${corps}`).digest('base64');
  assert.equal(entetes['webhook-signature'], `v1,${attendu}`);
  assert.equal(vus[0].entetes['webhook-id'], entetes['webhook-id']);
  assert.ok(Math.abs(Number(entetes['webhook-timestamp']) - Date.now() / 1000) < 5);
  const lu = JSON.parse(corps);
  assert.deepEqual([lu.type, lu.data.tag, lu.contact.email, lu.contact.tags], ['tag.added', 'K-lead', c.email, ['K-lead']]);
  assert.match((await essayerWebhook(w.id, appel)).ok ?? '', /204/);
  await q(`delete from webhooks`);
});

test('la signature suit l\'exemple publié de la convention', () => {
  // Vecteur d'essai public de la spécification Standard Webhooks : ce n'est la clé de personne.
  assert.equal(signer(`whsec_${'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'}`, 'msg_p5jXN8AQM9LWM0D4loKWxJek', 1614265330, '{"test": 2432232314}'), 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
});

test('après six échecs, la livraison est abandonnée', async () => {
  const w = await creerWebhook('https://example.com/hook', ['tag.added']);
  assert.ok('id' in w);
  const l = (await one<{ id: string }>(`insert into webhook_deliveries (webhook_id, event_id, type, attempts) select $1, max(id), 'tag.added', 5 from events returning id`, [w.id]))!;
  await livrer(l.id, async () => ({ statut: 500, ms: 1 }));
  assert.equal((await one<{ status: string }>(`select status from webhook_deliveries where id = $1`, [l.id]))!.status, 'failed');
  await q(`delete from webhooks`);
});
