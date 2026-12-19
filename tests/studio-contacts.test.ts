// Les outils des contacts : fichiers CSV, import, effacement, champs personnalisés. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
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
