// Les outils des contacts : fichiers CSV, import, effacement, champs personnalisés. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appliquerSchema, q, one } from '../src/lib/db';
import { lireCsv, cellule } from '../src/lib/studio/contacts-outils/csv';
import { importerContacts } from '../src/lib/studio/contacts-outils/import';
import { lireValeur } from '../src/lib/studio/contacts-outils/champs';
import { contactParEmail, effacerContact, enregistrerContact, changerStatutSms, ajouterTag } from '../src/lib/studio/contacts';

test('un CSV se lit avec ses guillemets, ses retours à la ligne et son séparateur', () => {
  assert.deepEqual(lireCsv('﻿Email;Nom\r\na@example.com;"Dupont; ""Jo"""\r\n\r\nb@example.com;"deux\nlignes"'), [['Email', 'Nom'], ['a@example.com', 'Dupont; "Jo"'], ['b@example.com', 'deux\nlignes']]);
});
test('une cellule qui serait lue comme une formule est neutralisée, pas un téléphone', () => {
  assert.equal(cellule('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(cellule('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(cellule('+33612345678'), '+33612345678');
  assert.equal(cellule(-12), '-12');
});
test('un import complète, n\'écrase pas par du vide, garde les désinscrits', async () => {
  await enregistrerContact({ email: 'lea@example.com', first_name: 'Léa', last_name: 'Martin' });
  await q(`insert into contact_fields (key, label, type) values ('ville', 'City', 'text') on conflict do nothing`);
  const r = await importerContacts('Email,First name,City,Subscribed,Tags\nLEA@example.com,,Lyon,yes,"Lead, VIP"\nparti@example.com,Tom,,no,\nfaux,x,y,yes,', { tag: 'Import mars' });
  assert.deepEqual([r.lus, r.crees, r.completes, r.ignores], [3, 1, 1, 1]);
  const lea = (await contactParEmail('lea@example.com'))!;
  assert.equal(lea.first_name, 'Léa');
  assert.equal(lea.fields.ville, 'Lyon');
  assert.equal((await contactParEmail('parti@example.com'))!.email_status, 'unsubscribed');
  // Un second fichier ne réinscrit personne.
  await importerContacts('Email,Subscribed\nparti@example.com,yes', {});
  // Un tableur retire le « + » d'un numéro ; d'autres fichiers n'ont jamais eu d'indicatif.
  await importerContacts('Email,Phone\ntel1@example.com,33612345671\ntel2@example.com,06 12 34 56 72\ntel3@example.com,+14155550173', { indicatif: '+33' });
  assert.deepEqual(await Promise.all([1, 2, 3].map(async (n) => (await contactParEmail(`tel${n}@example.com`))!.phone)), ['+33612345671', '+33612345672', '+14155550173']);
  assert.equal((await contactParEmail('parti@example.com'))!.email_status, 'unsubscribed');
  const tags = (await q<{ name: string }>(`select t.name from contact_tags c join tags t on t.id = c.tag_id where c.contact_id = $1 order by 1`, [lea.id])).map((t) => t.name);
  assert.deepEqual(tags, ['Import mars', 'Lead', 'VIP']);
});
test('un import ne réinscrit personne, quels que soient les mots de l\'outil quitté', async () => {
  const etats = async (fichier: string) => {
    await importerContacts(fichier, {});
    return Promise.all(fichier.split('\n').slice(1).map(async (l) => (await contactParEmail(l.split(',')[0]))!.email_status));
  };
  assert.deepEqual(await etats('Email,Subscription Status\np1@example.com,Subscribed\np2@example.com,Not subscribed\np3@example.com,Unconfirmed\np4@example.com,UNSUBSCRIBED'),
    ['active', 'unsubscribed', 'unconfirmed', 'unsubscribed']);
  assert.deepEqual(await etats('Email,Email Marketing Status\nm1@example.com,opted_out\nm2@example.com,NEVER_SUBSCRIBED\nm3@example.com,opted in\nm4@example.com,'),
    ['unsubscribed', 'unsubscribed', 'active', 'active']);
  assert.deepEqual(await etats('Email,Unsubscribed\nu1@example.com,true\nu2@example.com,false\nu3@example.com,2026-03-04\nu4@example.com,'),
    ['unsubscribed', 'active', 'unsubscribed', 'active']);
  assert.deepEqual(await etats('Email,Unsubscribed from marketing emails,Accepts marketing\nc1@example.com,true,\nc2@example.com,false,yes\nc3@example.com,,no'),
    ['unsubscribed', 'active', 'unsubscribed']);
  // Une date, un motif : une colonne de désinscription remplie veut dire que la personne est partie. Un lien, non.
  assert.deepEqual(await etats('Email Address,OPTIN_TIME,OPTIN_IP,UNSUB_TIME,UNSUB_REASON\nk1@example.com,2023-01-02 10:00:00,192.0.2.7,2024-05-06 11:00:00,\nk2@example.com,2023-01-02 10:00:00,192.0.2.8,,\nk3@example.com,,,,Too many emails'),
    ['unsubscribed', 'active', 'unsubscribed']);
  assert.deepEqual(await etats('Email,Unsubscribe link\nl1@example.com,https://example.com/u/1'), ['active']);
  // Un statut inconnu n'est pas un oui ; un « Status » qui ne parle pas d'e-mails ne compte pas.
  assert.deepEqual(await etats('Email,Statut\nd1@example.com,Désabonné\nd2@example.com,Abonné\nd3@example.com,Archivé\nd4@example.com,Non abonné'),
    ['unsubscribed', 'active', 'unconfirmed', 'unsubscribed']);
  assert.deepEqual(await etats('Email,Status\na1@example.com,Active\na2@example.com,Cancelled\na3@example.com,Non-Subscribed\na4@example.com,'),
    ['active', 'unconfirmed', 'unsubscribed', 'active']);
  assert.deepEqual(await etats('Email,Status\nv1@example.com,Lead\nv2@example.com,Customer'), ['active', 'active']);
  assert.deepEqual(await etats('Email,Email status\nw1@example.com,2\nw2@example.com,yes\nw3@example.com,no'), ['unconfirmed', 'active', 'unsubscribed']);
  assert.equal((await importerContacts('Email,Email status\nz1@example.com,Archived\nz2@example.com,Subscribed\nw1@example.com,Archived', {})).attente, 1);
  // Ce qui est dit des SMS ne dit rien des e-mails.
  assert.deepEqual(await etats('Email,Accepts Email Marketing,Accepts SMS Marketing\ns1@example.com,yes,no\ns2@example.com,no,yes'), ['active', 'unsubscribed']);
  assert.deepEqual(await etats('Email,SMS opt-out,Email and SMS opt-out\ns3@example.com,yes,\ns4@example.com,,yes'), ['active', 'unsubscribed']);
  // Quelqu'un qui reçoit déjà nos e-mails ne repasse pas en attente.
  assert.deepEqual(await etats('Email,Status\np1@example.com,Pending'), ['active']);
});
test('un nouveau numéro repart sans accord SMS', async () => {
  const { contact } = await enregistrerContact({ email: 'num@example.com', phone: '+33612345678' });
  await changerStatutSms(contact.id, 'opted_in', { wording: 'ok' });
  assert.equal((await enregistrerContact({ email: 'num@example.com', phone: '+33612345678' })).contact.sms_status, 'opted_in');
  assert.equal((await enregistrerContact({ email: 'num@example.com', phone: '+33700000000' })).contact.sms_status, 'none');
});
test('effacer : tout part sans achat ; avec un achat, la commande reste, anonyme, et l\'adresse peut revenir', async () => {
  const a = (await enregistrerContact({ email: 'sans@example.com' })).contact;
  await effacerContact(a.id);
  assert.equal(await one(`select 1 from contacts where id = $1`, [a.id]), null);
  const b = (await enregistrerContact({ email: 'client@example.com', first_name: 'Bob', phone: '+33611111111' })).contact;
  await ajouterTag(b.id, { name: 'Customer' });
  await q(`insert into sales (contact_id, provider, currency, status) values ($1, 'test', 'USD', 'paid')`, [b.id]);
  await effacerContact(b.id);
  const reste = await one<{ email: string; phone: string | null; first_name: string | null }>(`select email, phone, first_name from contacts where id = $1`, [b.id]);
  assert.match(reste!.email, /@deleted\.invalid$/);
  assert.deepEqual([reste!.phone, reste!.first_name], [null, null]);
  assert.equal((await one<{ n: number }>(`select count(*)::int as n from events where contact_id = $1`, [b.id]))!.n, 0);
  // Effacé par une version d'avant : le schéma rejoué retire le nom et l'adresse restés sur sa commande.
  const v = await one<{ id: string }>(`update sales set shipping = '{"name":"Bob","city":"Lyon","country":"FR"}' where contact_id = $1 returning id`, [b.id]);
  await q(`insert into checkouts (token_hash, contact_id, sale_id, provider, buyer) values ('bob', $1, $2, 'test', '{"first_name":"Bob"}')`, [b.id, v!.id]);
  await appliquerSchema();
  assert.deepEqual(await one(`select s.shipping, c.buyer from sales s join checkouts c on c.sale_id = s.id where s.id = $1`, [v!.id]), { shipping: { country: 'FR' }, buyer: null });
  assert.equal((await enregistrerContact({ email: 'client@example.com' })).cree, true);
});
test('une valeur de champ doit convenir à son type', () => {
  const c = (type: 'number' | 'date' | 'select', options: string[] = []) => ({ key: 'x', label: 'X', type, options, position: 0 });
  assert.equal(lireValeur(c('number'), '12,5'), 12.5);
  assert.equal(lireValeur(c('number'), 'abc'), undefined);
  assert.equal(lireValeur(c('date'), '2026-02-30x'), undefined);
  assert.equal(lireValeur(c('select', ['A']), 'B'), undefined);
  assert.equal(lireValeur(c('select', ['A']), ''), null);
});
