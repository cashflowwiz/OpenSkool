// Quitter systeme.io avec son compte : lecture, aperçu, écriture, second passage, pannes. Base en mémoire, faux compte.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { ecrireReglage } from '../src/lib/reglages';
import { ecrireOutils } from '../src/lib/outils';
import { changerStatutEmail, contactParEmail, effacerContact, enregistrerContact, retirerTag, tagsDuContact } from '../src/lib/studio/contacts';
import { avancer, commencer, confirmer, continuer, dernierPassage, interrompre, lePassage, type Passage } from '../src/lib/studio/reprise/moteur';
import { avancement, bilan, type Bilan } from '../src/lib/studio/reprise/bilan';
import { accesCommunaute } from '../src/lib/communaute';
import { imagePublique } from '../src/lib/presentation';
import { accueilRepris, remplacante } from '../src/lib/studio/reprise/liens';
import { LISTE_CHAPITRES, phrase, type Chapitre } from '../src/lib/studio/reprise/phrases';
import { executerTaches } from '../src/lib/studio/taches';
import { enregistrerBrouillon, lireEtape, lireEtapes, prixDeEtape } from '../src/lib/studio/tunnels/etapes';
import { tousLesBlocs } from '../src/lib/studio/tunnels/pages';
import { ECRITURE } from '../src/lib/studio/reprise/ecriture';
import { lireEntier } from '../src/lib/studio/reprise/api';
import { compteEssai, CLE_ESSAI, FauxSysteme, LONG, pagePublique } from './faux-systeme';

process.env.SITE_URL = 'https://site.example.com';
const tout = { chapters: LISTE_CHAPITRES, agreed_emails: true, agreed_pages: true };
const n = async (table: string, ou = 'true'): Promise<number> => Number((await one<{ n: number }>(`select count(*)::int as n from ${table} where ${ou}`))!.n);

/** Avance jusqu'à ce que le passage attende quelqu'un, en remettant à maintenant ce qui attendait systeme.io. */
async function pousser(f: FauxSysteme, id: string): Promise<Passage> {
  for (let i = 0; i < 400; i++) {
    await f.pendant(() => avancer(id, f.env, 60_000));
    const p = (await lePassage(id))!;
    if (p.status !== 'reading' && p.status !== 'writing') return p;
  }
  throw new Error('Le passage ne finit pas.');
}
// L'aperçu annonce exactement ce que l'écriture fera : ce qui arrivera, ce qui est déjà là, ce qui est laissé de côté.
const annonce = (b: Bilan) => b.chapitres.flatMap((c) => c.lignes).map((l) => `${l.sorte} : ${l.lus - l.deja - l.laisses} nouveaux, ${l.deja} déjà là, ${l.laisses} laissés`);
const fait = (b: Bilan) => b.chapitres.flatMap((c) => c.lignes).map((l) => `${l.sorte} : ${l.crees} nouveaux, ${l.deja} déjà là, ${l.laisses} laissés`);
async function reprendre(f: FauxSysteme, chapters: Chapitre[] = LISTE_CHAPITRES): Promise<{ apercu: Bilan; fin: Bilan; passage: Passage }> {
  const id = await commencer({ ...tout, chapters });
  assert.ok(id);
  const lu = await pousser(f, id);
  assert.equal(lu.status, 'ready', lu.error ?? '');
  const apercu = await bilan(lu);
  assert.ok(await confirmer(id));
  const p = await pousser(f, id);
  assert.equal(p.status, 'done', p.error ?? '');
  const fin = await bilan(p);
  assert.deepEqual(annonce(apercu), fait(fin));
  assert.deepEqual([apercu.ecarts, fin.ecarts], [[], []], 'le faux compte répond comme la documentation');
  return { apercu, fin, passage: p };
}
const etapesDe = async (tunnel: string) => Promise.all((await lireEtapes(tunnel)).map(async (e) => (await lireEtape(e.id))!));
const ligne = (b: Bilan, sorte: string) => { const l = b.chapitres.flatMap((c) => c.lignes).find((x) => x.sorte === sorte); return l ? [l.lus, l.crees, l.deja, l.laisses] : null; };
const codes = (b: Bilan) => Object.fromEntries(b.manques.flatMap((c) => c.manques.map((m) => [m.code, m.n])));

before(async () => {
  await ecrireOutils('tout');
  await ecrireReglage('SYSTEME_IO_API_KEY', CLE_ESSAI);
});

const compte = compteEssai();
const f = new FauxSysteme(compte);
let premier: Awaited<ReturnType<typeof reprendre>>;

test('tout le compte est lu sans rien écrire ici, puis repris après un oui', async () => {
  // Ana est déjà là, avec son prénom à elle ; Dan s'est désinscrit ici.
  const ana = (await enregistrerContact({ email: 'ana@example.com', first_name: 'Anna', source: 'manual' })).contact;
  const dan = (await enregistrerContact({ email: 'dan@example.com' })).contact;
  await changerStatutEmail(dan.id, 'unsubscribed');
  const avant = [await n('contacts'), await n('products'), await n('funnels')];

  const id = (await commencer(tout))!;
  assert.equal(await commencer(tout), null, 'un seul passage à la fois');
  const lu = await pousser(f, id);
  assert.equal(lu.status, 'ready', lu.error ?? '');
  assert.deepEqual([await n('contacts'), await n('products'), await n('funnels')], avant, 'l\'aperçu n\'écrit rien');
  const apercu = await bilan(lu);
  assert.deepEqual(ligne(apercu, 'contact'), [126, 0, 2, 1]);
  assert.deepEqual([ligne(apercu, 'course'), ligne(apercu, 'community'), ligne(apercu, 'member')], [[2, 0, 0, 0], [1, 0, 0, 0], [3, 0, 0, 0]]);

  assert.equal(await confirmer(id), true);
  assert.equal(await confirmer(id), false, 'un seul oui');
  const p = await pousser(f, id);
  assert.equal(p.status, 'done', p.error ?? '');
  const fin = await bilan(p);
  premier = { apercu, fin, passage: p };
  assert.deepEqual(annonce(apercu), fait(fin));
  assert.deepEqual(codes(apercu), codes(fin), 'tout ce qui est à vérifier est dit avant le oui');
  assert.deepEqual(await avancement(id), { faits: (await avancement(id)).total, total: (await avancement(id)).total });

  // Contacts : 125 adresses valables, dont deux déjà là.
  assert.deepEqual(ligne(fin, 'contact'), [126, 123, 2, 1]);
  assert.equal(await n('contacts', 'deleted_at is null'), 125);
  const a = (await contactParEmail('ana@example.com'))!;
  assert.equal(a.id, ana.id);
  assert.deepEqual([a.first_name, a.last_name, a.phone], ['Anna', 'Reed', '+14155550101'], 'complétée, jamais écrasée');
  assert.equal(a.fields.camera, 'X100');
  assert.deepEqual((await tagsDuContact(a.id)).map((t) => t.name).sort(), ['Buyer', 'Lead']);
  const etat = async (e: string) => (await contactParEmail(e))!.email_status;
  assert.deepEqual([await etat('ben@example.com'), await etat('cleo@example.com'), await etat('dan@example.com'), await etat('eve@example.com')], ['unsubscribed', 'bounced', 'unsubscribed', 'active']);
  assert.equal((await contactParEmail('ben@example.com'))!.source, 'systeme.io');
  assert.equal(new Date((await contactParEmail('ben@example.com'))!.created_at).toISOString().slice(0, 10), '2025-03-04');
  const eve = (await contactParEmail('eve@example.com'))!.fields, cleo = (await contactParEmail('cleo@example.com'))!.fields;
  assert.equal(eve.systeme_io_phone, '0612345678', 'un numéro sans indicatif est gardé tel quel');
  assert.deepEqual([eve.phone_sio, eve.lens], ['At work: 12', '50 mm'], 'un champ à elle n\'est ni pris pour un champ d\'office, ni perdu quand la liste des champs le tait');
  assert.deepEqual([String(cleo.camera).length, codes(fin).contact_texte], [500, 1], 'un texte coupé se dit');
  assert.deepEqual((await q<{ status: string; source: string }>(`select c.status, c.source from consents c join contacts k on k.id = c.contact_id where k.email = 'ben@example.com'`)).map((c) => [c.status, c.source]), [['opted_out', 'systeme.io']]);
  // Un nom de tag trop long est coupé ; un champ d'office que personne n'a rempli n'encombre pas.
  assert.equal(await n('tags', `name = '${LONG.slice(0, 60).trim()}'`), 1);
  assert.deepEqual((await q<{ key: string; label: string }>(`select key, label from contact_fields order by key`)).map((c) => [c.key, c.label]),
    [['camera', 'Camera'], ['country', 'Country'], ['lens', 'lens'], ['phone_sio', 'Other phone'], ['systeme_io_phone', 'Phone (systeme.io)']], 'un champ d\'office nommé par son seul identifiant se lit quand même');
});

test('une formation arrive hors ligne, dans l\'ordre, avec ses élèves', async () => {
  const p = (await one<{ id: string; slug: string; description: string; cover_url: string; buy_url: string | null; published: boolean }>(`select * from products where title = 'Photo basics'`))!;
  assert.equal(p.published, false);
  assert.equal(p.buy_url, 'https://site.example.com/f/photo-funnel/the-course', 'sa page de vente, à sa nouvelle adresse');
  assert.equal(p.description, 'Learn to shoot.');
  assert.match(p.cover_url, /^\/api\/image\//);
  const programme = await q<{ section: string; lecon: string; published: boolean }>(`select s.title as section, l.title as lecon, l.published from lessons l join sections s on s.id = l.section_id where l.product_id = $1 order by s.position, l.position`, [p.id]);
  assert.deepEqual(programme.map((l) => [l.section, l.lecon, l.published]), [['Start here', 'Welcome', false], ['Start here', 'Your camera', false], ['Light', 'Golden hour', false]]);
  const eleves = await q<{ email: string; name: string | null; email_notifications: boolean }>(`select distinct u.email, u.name, u.email_notifications from users u join orders o on o.user_id = u.id join order_items i on i.order_uuid = o.uuid where i.product_uuid = $1 order by 1`, [`formation:${p.id}`]);
  assert.deepEqual(eleves.map((e) => [e.email, e.name, e.email_notifications]), [['ana@example.com', 'Anna Reed', true], ['ben@example.com', 'Ben', false]], 'ni accès partiel, ni accès fermé, ni formation absente');
  const c = codes(premier.fin);
  assert.deepEqual([c.lecon_delai, c.acces_partiel, c.acces_ferme, c.acces_sans_cours], [1, 1, 1, 1]);
  assert.deepEqual([c.lecon_eteinte, c.cours_eteint, c.tunnel_eteint, c.regle_eteinte], [1, 1, 1, 1], 'ce qui était éteint là-bas se dit : ici, tout arrive éteint');
  assert.deepEqual([c.cours_certificat, c.cours_rappel, c.cours_langue, c.cours_code], [1, 1, 1, 1], 'ce que la formation faisait de plus là-bas');
  assert.deepEqual([c.cours_vente, await n('products', `title = 'Coming soon' and buy_url is null`)], [1, 1], 'une page de vente qui n\'est pas là se dit');
});

test('une communauté devient une formation sans leçon, qui en ouvre l\'entrée à ses membres', async () => {
  const p = (await one<{ id: string; slug: string; cover_url: string; published: boolean }>(`select * from products where title = 'Photo club'`))!;
  assert.deepEqual([p.slug, p.published, await n('sections', `product_id = '${p.id}'`)], ['photo-club', false, 0]);
  assert.match(p.cover_url, /^\/api\/image\//);
  assert.ok(await n('products', `position > (select position from products where id = '${p.id}')`) === 0, 'après les formations');
  // Ni la fiche sans adresse, ni celle qui n'existe plus. Les droits se lisent hors ligne aussi.
  const membres = await q<{ id: string; email: string; email_notifications: boolean }>(`select u.id, u.email, u.email_notifications from users u join orders o on o.user_id = u.id join order_items i on i.order_uuid = o.uuid where i.product_uuid = $1 order by 2`, [`formation:${p.id}`]);
  assert.deepEqual(membres.map((m) => [m.email, m.email_notifications]), [['ana@example.com', true], ['cleo@example.com', false], ['reader0@example.com', true]]);
  const cleo = membres[1];
  assert.equal(await accesCommunaute({ id: cleo.id, email: cleo.email, name: null, email_notifications: false, prenom: null, photo_maj: null, admin: false, vraiAdmin: false, vueClient: false }), true);
  assert.deepEqual((await one<{ grants: object }>(`select grants from offers where name = 'Community pass'`))!.grants, { courses: [p.id] }, 'ce que vendait la communauté l\'ouvre encore');
  const dit = premier.fin.manques.flatMap((x) => x.manques).find((m) => m.code === 'communaute')!;
  assert.deepEqual([dit.n, dit.details], [1, [{ texte: 'Photo club', lien: `/admin/produits/${p.id}` }]]);
  assert.equal(await remplacante('/community/club'), '/communaute');
});

test('les produits, leurs prix et leurs codes', async () => {
  const o = (await one<{ id: string; grants: { courses: string[]; tags: string[]; files: { name: string; url: string }[] } }>(`select * from offers where name = 'Photo course'`))!;
  const f11 = (await one<{ id: string }>(`select id from products where title = 'Photo basics'`))!.id, acheteur = (await one<{ id: string }>(`select id from tags where name = 'Buyer'`))!.id;
  assert.deepEqual(o.grants, { courses: [f11], tags: [acheteur], files: [{ name: 'Presets.zip', url: 'https://files.example.com/presets.zip' }] });
  const prix = await q<{ label: string; type: string; amount_cents: number; interval: string | null; installments: number | null; trial_days: number }>(`select label, type, amount_cents, interval, installments, trial_days from prices where offer_id = $1 order by position`, [o.id]);
  assert.deepEqual(prix.map((x) => [x.label, x.type, Number(x.amount_cents), x.interval, x.installments, x.trial_days]),
    [['One payment', 'one_time', 4900, null, null, 0], ['Monthly', 'subscription', 900, 'month', null, 7], ['Three payments', 'payment_plan', 2000, 'month', 3, 0]]);
  assert.equal(await n('prices p join offers o on o.id = p.offer_id', `o.name = 'Community pass'`), 0, 'une devise inconnue ici');
  assert.deepEqual((await q<{ label: string; kind: string }>(`select p.label, o.kind from prices p join offers o on o.id = p.offer_id where o.name = 'Print' order by p.position`)).map((x) => [x.label, x.kind]), [['Wide', 'physical'], ['Small', 'physical'], ['Large', 'physical']]);
  const code = (await one<{ value: string; offer_ids: string[]; max_uses: number; recurring: boolean; archived_at: string | null }>(`select * from coupons where code = 'WELCOME10'`))!;
  assert.deepEqual([Number(code.value), code.offer_ids, code.max_uses, code.recurring, code.archived_at], [10, [o.id], 100, true, null]);
  // Un code que nulle page n'acceptait vaudrait ici pour toutes les offres : il naît éteint. Un code éteint le reste.
  assert.equal(await n('coupons', `code in ('NOWHERE','OLD5') and archived_at is not null`), 2);
  const c = codes(premier.fin);
  assert.deepEqual([c.code_forme, c.code_detache, c.prix_detache, c.prix_devise, c.produit_communaute, c.produit_port, c.produit_mail], [1, 1, 1, 1, undefined, 2, 1]);
});

test('un produit garde son stock et son image', async () => {
  const [ancien, tirage] = await q<{ sales_limit: number | null; image_url: string | null }>(`select sales_limit, image_url from offers where kind = 'physical' order by name`);
  assert.deepEqual([tirage.sales_limit, ancien.sales_limit, ancien.image_url], [5, 0, null], 'le stock des versions s\'additionne, et zéro veut dire épuisé');
  assert.equal(await n('offers', `kind = 'digital' and sales_limit is not null`), 0);
  assert.equal(await imagePublique(tirage.image_url!.replace('/api/image/', '')), true, 'un acheteur sans compte la voit');
  assert.deepEqual((await q<{ label: string }>(`select label from prices where archived_at is not null`)).map((p) => p.label), ['Wide'], 'le prix d\'une version épuisée attend d\'être rétabli');
  const c = codes(premier.fin);
  assert.deepEqual([c.produit_versions, c.version_epuisee, c.produit_epuise, c.produit_images, c.produit_image], [1, 1, 1, 1, 1]);
});

test('un tunnel arrive hors ligne, avec ses pages, ses prix et ses liens', async () => {
  const t = (await one<{ id: string; slug: string; goal: string }>(`select * from funnels where name = 'Photo funnel'`))!;
  assert.deepEqual([t.slug, t.goal], ['photo-funnel', 'sell']);
  const etapes = await etapesDe(t.id);
  assert.deepEqual(etapes.map((e) => [e.kind, e.slug, e.published]), [['optin', 'free-guide', false], ['thankyou', 'thanks', false], ['sales', 'the-course', false], ['checkout', 'order-form', false], ['upsell', 'one-more', false], ['thankyou', 'receipt', false]],
    'l\'adresse reprend l\'ancienne, sauf quand elle n\'était qu\'un numéro');
  const blocs = (i: number) => [...tousLesBlocs(etapes[i].page.blocks)];
  const inscription = blocs(0).find((b) => b.type === 'optin')!;
  assert.deepEqual(inscription.type === 'optin' && [inscription.button, inscription.fields.map((x) => [x.name, x.required])], ['Send me the guide', [['first_name', false], ['email', true], ['custom:camera', true]]]);
  const image = blocs(0).find((b) => b.type === 'image')!;
  assert.match(image.type === 'image' ? image.url : '', /^\/f\/media\/[0-9a-f-]{36}\.png$/, 'l\'image est copiée ici');
  assert.ok(blocs(0).some((b) => b.type === 'text' && b.md.includes('{{first_name}}')));
  assert.equal(etapes[0].page.style.accent, '#c81e1e');
  assert.deepEqual([etapes[0].settings.seo_title, etapes[0].settings.double_optin], ['Free photo guide', true]);
  assert.deepEqual(etapes.map((e) => e.settings.indexable), [true, false, true, true, false, false], 'ce que Google pouvait montrer reste visible, sauf les remerciements et les offres en un clic');
  const bouton = blocs(1).find((b) => b.type === 'button')!;
  assert.deepEqual(bouton.type === 'button' && [bouton.action, bouton.step], ['step', etapes[2].id], 'un lien vers une autre page du tunnel la suit');
  const dehors = blocs(2).find((b) => b.type === 'button')!;
  assert.deepEqual(dehors.type === 'button' && [dehors.action, dehors.url], ['url', 'https://elsewhere.example.org/join']);
  assert.deepEqual(blocs(2).flatMap((b) => (b.type === 'countdown' ? [[b.end, b.step, b.message]] : [])), [['step', etapes[0].id, ''], ['zero', '', '']], 'un compte à rebours ouvre encore la page du tunnel qu\'il ouvrait');
  // Le bon de commande montre les prix de sa page, et propose le tirage en plus.
  const vente = await prixDeEtape(etapes[3].id);
  const noms = new Map((await q<{ id: string; label: string }>(`select id, label from prices`)).map((p) => [p.id, p.label]));
  assert.deepEqual(vente.filter((p) => p.role === 'main').map((p) => noms.get(p.price_id)), ['One payment', 'Three payments']);
  assert.deepEqual(vente.filter((p) => p.role === 'bump').map((p) => [p.headline, noms.get(p.price_id)]), [['Print', 'Small'], ['Yes, add the checklist', 'With an order']], 'une version épuisée laisse sa place à la suivante, et une option se vend au prix de sa page');
  const memo = (await one<{ image_url: string; description: string }>(`select o.image_url, sp.description from step_prices sp join prices p on p.id = sp.price_id join offers o on o.id = p.offer_id where o.name = 'Checklist'`))!;
  assert.equal(memo.description, 'Don\'t forget a thing.\n• Light\n• Focus', 'l\'option garde les mots que sa page lui donnait');
  assert.equal(await imagePublique(memo.image_url.replace('/api/image/', '')), true, 'et son image, qui devient celle du produit');
  const accord = blocs(3).at(-1)!;
  assert.equal(accord.type === 'text' && accord.md, 'I accept the [terms of sale](https://example.com/terms)', 'le texte de la case suit le bon de commande');
  assert.deepEqual((await prixDeEtape(etapes[4].id)).map((p) => noms.get(p.price_id)), ['Small']);
  // Une offre en plus ne se voit qu'après un achat : c'est bien sa page qui arrive, pas le bon de commande où un visiteur est envoyé.
  assert.deepEqual(blocs(4).map((x) => (x.type === 'heading' ? x.text : x.type === 'offer' ? x.yes : x.type)), ['section', 'One more thing', 'Yes please']);
  // Une page fermée garde sa place, avec une page de départ.
  const w = (await one<{ id: string }>(`select id from funnels where name = 'Webinar'`))!;
  assert.deepEqual((await etapesDe(w.id)).map((e) => [e.kind, e.page.blocks.length > 0]), [['optin', true], ['page', true]]);
  const c = codes(premier.fin);
  assert.deepEqual([c.page_illisible, c.page_type, c.element, c.sondage, c.ajout_perdu, c.rebours_fin, c.code, c.image_partage], [1, 1, 1, 1, 1, 1, 1, 1]);
  const moyens = premier.fin.manques.flatMap((x) => x.manques).find((m) => m.code === 'commande_moyens')!;
  assert.deepEqual(moyens.details, [{ texte: 'Photo funnel · Order form · Klarna, PayPal, new-one', lien: `/studio/tunnels/${t.id}/etapes/${etapes[3].id}` }], 'les moyens de payer qui n\'existent pas ici');
});

test('les anciens liens mènent aux nouvelles pages, sur le domaine que la personne a gardé', async () => {
  const ici = '/f/photo-funnel/free-guide';
  assert.deepEqual(await Promise.all(['/free-guide', '/free-guide/', '/school/course/photo-basics', '/12ab34cd-f18f5ca3-719ea6ee'].map(remplacante)), [ici, ici, '/p/photo-basics', '/f/photo-funnel/order-form']);
  assert.deepEqual(await Promise.all(['/', '/free', '/free-guide/more', '//photo.example.com/free-guide', '/%E0%A4%A'].map(remplacante)), [null, null, null, null, null]);
  // Une page qui s'ouvrait à la racine du domaine y reste, dès que ce domaine est celui du site et qu'elle est publiée.
  const site = process.env.SITE_URL, etape = (await one<{ id: string }>(`select s.id from funnel_steps s join funnels f on f.id = s.funnel_id where f.slug = 'photo-funnel' and s.slug = 'free-guide'`))!.id;
  const adresse = (url: string) => q(`update import_items set data = data || jsonb_build_object('url', $2::text) where kind = 'step' and local_id = $1`, [etape, url]);
  const publier = (oui: boolean) => q(`update funnel_steps set published = $2 where id = $1`, [etape, oui]);
  await adresse('https://www.photo.example.com/');
  await publier(true);
  assert.equal(await accueilRepris(), null, 'le site répond encore ailleurs');
  process.env.SITE_URL = 'https://photo.example.com';
  assert.equal(await accueilRepris(), ici);
  await publier(false);
  assert.equal(await accueilRepris(), null, 'une page hors ligne ne ferme pas la racine');
  process.env.SITE_URL = site;
  await adresse('https://photo.example.com/free-guide');
});

test('les campagnes, le brouillon et les règles, sans que rien ne parte', async () => {
  const s = (await one<{ id: string }>(`select id from sequences where name = 'Welcome'`))!;
  const mails = await q<{ subject: string; body_md: string; delay_minutes: number; send_time: string | null; days: number[]; active: boolean }>(`select * from sequence_steps where sequence_id = $1 order by position`, [s.id]);
  assert.deepEqual(mails.map((m) => [m.subject, m.delay_minutes, m.send_time?.slice(0, 5) ?? null, m.active]), [['Hello {{first_name}}', 0, null, true], ['Day two', 1440, '09:00', false]]);
  assert.deepEqual(mails[1].days, [1, 2, 3, 4, 5]);
  assert.match(mails[0].body_md, /\[See the course\]\(https?:\/\/[^)]*\/f\/photo-funnel\/the-course\)/, 'un lien vers une page reprise mène à la nouvelle');
  assert.match(mails[0].body_md, /!\[Camera\]\((https?:\/\/[^)]*)?\/f\/media\/[0-9a-f-]{36}\.png\)/);
  const b = await q<{ subject: string; status: string; body_md: string; include_tags: string[]; exclude_tags: string[] }>(`select * from broadcasts`);
  assert.deepEqual(b.map((x) => [x.subject, x.status, x.include_tags.length, x.exclude_tags.length]), [['Spring news', 'draft', 1, 1]]);
  assert.match(b[0].body_md, /\{nickname\}/);
  const a = await q<{ name: string; active: boolean; triggers: { type: string; filter: Record<string, string> }[]; steps: { type: string }[] }>(`select * from automations order by created_at`);
  assert.equal(a.length, 4);
  assert.ok(a.every((x) => x.active === false), 'toujours éteintes');
  assert.deepEqual(a.map((x) => [x.triggers[0].type, x.steps.map((y) => y.type)]), [['tag.added', ['enroll_sequence', 'add_tag']], ['form.submitted', ['send_email']], ['offer.purchased', ['give_course']], ['form.submitted', ['give_course', 'give_course']]]);
  assert.ok(a.every((x) => Object.keys(x.triggers[0].filter).length > 0), 'un filtre vide voudrait dire « n\'importe lequel »');
  assert.equal(await n('sequence_enrollments'), 0);
  assert.equal(await n('messages_out'), 0);
  assert.equal(await n('automation_runs'), 0);
  assert.equal(await n('jobs', `kind <> 'reprise.avancer' and done_at is null and kind not like 'evenement.%'`), 0);
  const c = codes(premier.fin);
  assert.deepEqual([c.mail_champ, c.mail_visuel, c.mail_envoye, c.mail_prevu, c.regle_declencheur, c.regle_action, c.regle_cible], [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual([c.regle_bouton, c.regle_progressif], [1, 1], 'un seul formulaire de la page, une formation ouverte peu à peu : ici, ils ouvrent plus large');
  const donnees = (await q<{ title: string }>(`select p.title from automations a cross join lateral jsonb_array_elements(a.steps) with ordinality e(e, i) join products p on p.id::text = e.e->>'course_id' where a.name like 'Free guide%' or jsonb_array_length(a.steps) = 2 and a.steps->1->>'type' = 'give_course' order by e.i`)).map((r) => r.title);
  assert.deepEqual(donnees, ['Photo basics', 'Photo club'], 'une communauté s\'ouvre comme une formation');
});

test('rien ne s\'écrit chez systeme.io, et la clé ne se montre nulle part', async () => {
  assert.ok(f.demandes.length > 30);
  assert.ok(f.demandes.every((d) => d.methode === 'GET' && !d.corps && d.cle === CLE_ESSAI && !d.adresse.includes(CLE_ESSAI)));
  for (const t of ['imports', 'import_items', 'jobs', 'events', 'reglages']) assert.equal(await n(`${t} x`, `x::text like '%${CLE_ESSAI}%'`), 0, t);
});

test('le bilan ne dit que des phrases connues, et les coordonnées ne restent pas dans la reprise', async () => {
  for (const r of await q<{ c: string }>(`select distinct x->>'c' as c from import_items i cross join lateral jsonb_array_elements(i.notes) x`)) assert.ok(phrase(r.c), r.c);
  assert.equal(await n('import_items', `kind in ('contact','enrollment') and state in ('done','kept') and (name <> '' or data is not null)`), 0);
  assert.equal(await n('import_items', `data::text like '%@example.com%'`), 0);
  assert.deepEqual(premier.fin.fichiers.map((x) => x.nom), ['Workbook.pdf', 'Presets.zip']);
});

test('un second passage ne double rien et ne défait pas ce qui a été fait ici', async () => {
  const tables = ['contacts', 'tags', 'contact_fields', 'contact_tags', 'products', 'sections', 'lessons', 'offers', 'prices', 'coupons', 'funnels', 'funnel_steps', 'sequences', 'sequence_steps', 'broadcasts', 'automations', 'users', 'images', 'orders'];
  const compter = () => Promise.all(tables.map((t) => n(t)));
  const avant = await compter(), demandes = f.demandes.length;
  const r = await reprendre(f);
  assert.deepEqual(await compter(), avant);
  assert.ok(!f.demandes.slice(demandes).some((d) => d.adresse.includes('types=image')), 'les images des produits déjà là ne se cherchent plus');
  assert.deepEqual(ligne(r.fin, 'contact'), [126, 0, 125, 1]);
  assert.equal(r.fin.chapitres.flatMap((c) => c.lignes).reduce((s, l) => s + l.crees, 0), 0);

  // Entre-temps : Ben se réinscrit ici, Ana perd un tag et sa fiche change, Eve est effacée, un tunnel est renommé, une leçon supprimée.
  const ben = (await contactParEmail('ben@example.com'))!, ana = (await contactParEmail('ana@example.com'))!, eve = (await contactParEmail('eve@example.com'))!;
  await changerStatutEmail(ben.id, 'active', { source: 'optin' });
  await retirerTag(ana.id, (await one<{ id: string }>(`select id from tags where name = 'Lead'`))!.id);
  await effacerContact(eve.id);
  await q(`update funnels set name = 'My funnel' where name = 'Photo funnel'`);
  await q(`delete from lessons where title = 'Golden hour'`);
  await q(`delete from coupons where code = 'WELCOME10'`);
  // Là-bas : le lecteur 0 se désinscrit, une personne et une leçon arrivent.
  const la = compte.listes['/contacts'] as { id: number; email: string; unsubscribed: boolean }[];
  la.find((c) => c.email === 'reader0@example.com')!.unsubscribed = true;
  la.push({ ...la[0], id: 999, email: 'new@example.com' });
  (compte.listes['/school/courses/11/modules-with-lectures'][0] as { modules: { id: number; lectures: object[] }[] }).modules[0].lectures.push({ id: 18, name: 'Blue hour', active: true, position: 2, delayBeforePreviousLecture: 0 });
  await reprendre(f);
  const etat = async (e: string) => (await contactParEmail(e))?.email_status ?? null;
  assert.deepEqual([await etat('ben@example.com'), await etat('reader0@example.com'), await etat('eve@example.com'), await etat('new@example.com')], ['active', 'unsubscribed', null, 'active']);
  assert.deepEqual((await tagsDuContact(ana.id)).map((t) => t.name), ['Buyer'], 'un tag retiré ici ne revient pas');
  assert.equal(await n('funnels', `name = 'My funnel'`), 1);
  assert.equal(await n('funnels', `name = 'Photo funnel'`), 0);
  assert.equal(await n('lessons', `title = 'Golden hour'`), 0, 'une leçon supprimée ici ne revient pas');
  assert.equal(await n('lessons', `title = 'Blue hour'`), 1);
  assert.equal(await n('coupons', `code = 'WELCOME10'`), 1, 'un code supprimé en entier revient');
});

test('une limite de débit fait attendre, une clé refusée arrête, et rien ne se perd', async () => {
  const c = compteEssai(), g = new FauxSysteme(c);
  g.pannes.set('/contacts', { statut: 429, fois: 1, attendre: 40 });
  const id = (await commencer({ ...tout, chapters: ['contacts'] }))!;
  await g.pendant(() => avancer(id, g.env, 60_000));
  const p = (await lePassage(id))!;
  assert.equal(p.status, 'reading');
  const s = (Date.parse(p.resume_at!) - Date.now()) / 1000;
  assert.ok(s > 30 && s <= 41, `reprise dans ${s} s`);
  assert.equal(await n('jobs', `cle = 'reprise:${id}' and done_at is null and run_at > now() + interval '30 seconds'`), 1);
  // Les tâches en attente ne tournent pas avant l'heure.
  await g.pendant(() => executerTaches(1000));
  g.pannes.set('/contacts', { statut: 401, fois: 1 });
  await g.pendant(() => avancer(id, g.env, 60_000));
  assert.deepEqual([(await lePassage(id))!.status, (await lePassage(id))!.error], ['stopped', 'cle_refusee']);
  assert.equal(await continuer(id), true);
  assert.equal((await pousser(g, id)).status, 'ready');
  await interrompre(id);
  assert.deepEqual([(await lePassage(id))!.status, (await lePassage(id))!.error], ['stopped', 'abandon']);
  assert.equal(await continuer(id), false);
  assert.equal(await n('import_items', `state = 'read' or (name || coalesce(data::text, '') || notes::text) like '%@example.com%'`), 0, 'un passage abandonné ne garde aucune coordonnée');
});

test('un élément en panne est laissé de côté, une partie refusée aussi, une vraie panne attend', async () => {
  const c = compteEssai(), g = new FauxSysteme(c);
  g.pannes.set('/automation/rules/121', { statut: 500, fois: 99 });
  g.pannes.set('/mailing/newsletters', { statut: 403, fois: 99 });
  const r = await reprendre(g, ['emails', 'rules']);
  assert.equal(codes(r.fin).illisible, 1);
  assert.deepEqual(r.fin.refus, ['Newsletters']);
  const muet = new FauxSysteme(c);
  for (const ch of ['/tags', '/contacts']) muet.pannes.set(ch, { statut: 503, fois: 99 });
  const id = (await commencer({ ...tout, chapters: ['contacts'] }))!;
  const p = await pousser(muet, id);
  assert.deepEqual([p.status, p.error], ['stopped', 'muet']);
  await interrompre(id);
  assert.equal((await dernierPassage())!.error, 'abandon');
});

test('une page se lit comme la voient ses visiteurs, sinon dans son aperçu, et jamais à la place d\'une autre', async () => {
  await q(`delete from funnels`);
  const c = compteEssai(), vus: string[] = [], ici = 'https://photo.example.com/', brouillon = c.pages[`${ici}one-more?preview=actual`];
  // L'aperçu montre aussi ce qui n'est pas publié ; éteinte, une page n'a plus que lui ; et une adresse qui montre une autre étape n'est pas la sienne.
  c.pages[`${ici}free-guide?preview=actual`] = brouillon;
  c.pages[`${ici}thanks?preview=actual`] = c.pages[`${ici}thanks`]; c.pages[`${ici}thanks`] = '<html>offline</html>';
  c.pages[`${ici}the-course`] = c.pages[`${ici}90ab12cd`];
  // Un numéro inconnu n'est celui d'aucune autre étape : la page est la sienne. Sans numéro, ce n'est pas une page de tunnel.
  c.pages[`${ici}90ab12cd`] = pagePublique([{ type: 'Headline', content: '<h1>Numbered elsewhere</h1>' }], { etape: 990086 });
  c.pages[`${ici}closed`] = pagePublique([{ type: 'Headline', content: '<h1>A blog</h1>' }]);
  const g = new FauxSysteme(c), page = g.env.page;
  g.env.page = (u) => { vus.push(u.replace(ici, '')); return page(u); };
  const { fin } = await reprendre(g, ['funnels']);
  const etapes = await etapesDe((await one<{ id: string }>(`select id from funnels where name = 'Photo funnel'`))!.id);
  const mots = (i: number) => [...tousLesBlocs(etapes[i].page.blocks)].flatMap((b) => (b.type === 'heading' ? [b.text] : []))[0];
  assert.deepEqual([mots(0), mots(1), mots(4), mots(5)], ['Shoot better photos', 'Check your inbox', 'One more thing', 'Numbered elsewhere']);
  assert.deepEqual(fin.manques.flatMap((x) => x.manques).find((m) => m.code === 'page_illisible')!.details.map((d) => d.texte), ['Photo funnel · The course · https://photo.example.com/the-course', 'Webinar · Sign up · https://photo.example.com/closed']);
  assert.deepEqual(vus.filter((u) => !u.startsWith('closed')).slice(0, 5), ['free-guide', 'thanks', 'thanks?preview=actual', 'the-course', 'the-course?preview=actual']);
});

test('une liste donnée d\'un seul tenant se lit jusqu\'au bout, même quand elle annonce une suite', async () => {
  const tous = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 })), vues: string[] = [];
  const servir = (avance: boolean) => (async (u: string | URL | Request) => {
    const apres = new URL(String(u)).searchParams.get('startingAfter'), d = apres && avance ? Number(apres) : 0;
    vues.push(new URL(String(u)).search);
    return new Response(JSON.stringify({ items: tous.slice(d, d + 10), hasMore: d + 10 < tous.length }));
  }) as typeof fetch;
  const vrai = globalThis.fetch;
  try {
    globalThis.fetch = servir(true);
    assert.equal((await lireEntier(CLE_ESSAI, '/mailing/campaigns/1/steps')).length, 25);
    assert.deepEqual(vues, ['', '?startingAfter=10', '?startingAfter=20'], 'aucun réglage que la documentation ne donne pas');
    globalThis.fetch = servir(false);
    assert.equal((await lireEntier(CLE_ESSAI, '/mailing/campaigns/1/steps')).length, 10, 'une suite qui n\'avance pas s\'arrête');
  } finally { globalThis.fetch = vrai; }
});

test('sans ses contacts, un produit emporte quand même les tags qu\'il pose', async () => {
  await q(`delete from offers`);
  await q(`delete from tags`);
  const g = new FauxSysteme(compteEssai());
  const avant = await n('contacts');
  await reprendre(g, ['products']);
  assert.equal(await n('contacts'), avant);
  assert.deepEqual((await q<{ name: string }>(`select name from tags`)).map((t) => t.name), ['Buyer']);
  assert.equal(await n('offers', `name = 'Photo course' and jsonb_array_length(grants->'tags') = 1`), 1);
});

test('un passage arrêté entre les tunnels et leurs pages se termine au suivant, sans écraser ce qui a été fait ici', async () => {
  await q(`delete from funnels`);
  const g = new FauxSysteme(compteEssai());
  const id = (await commencer({ ...tout, chapters: ['funnels'] }))!;
  assert.equal((await pousser(g, id)).status, 'ready');
  await confirmer(id);
  // Tour par tour, jusqu'à ce que les tunnels soient là et leurs pages pas encore.
  const pages = ECRITURE.findIndex((p) => p.nom === 'pages');
  while (((await lePassage(id))!.cursor.phase ?? 0) < pages) await g.pendant(() => avancer(id, g.env, 0));
  await interrompre(id);
  assert.deepEqual([(await lePassage(id))!.status, (await lePassage(id))!.error], ['stopped', 'pause']);
  const tunnel = (await one<{ id: string }>(`select id from funnels where name = 'Photo funnel'`))!.id;
  const avant = await etapesDe(tunnel);
  assert.equal(await n('page_revisions r join funnel_steps s on s.id = r.step_id', `s.funnel_id = '${tunnel}'`), 0);
  // Quelqu'un travaille la page de remerciement pendant l'arrêt ; un nouveau passage écrit les autres.
  const mienne = { ...avant[1].page, blocks: [{ id: 'aaaa1111', type: 'heading', text: 'Mine', level: 1, size: 'lg', align: 'left' }] };
  assert.ok(await enregistrerBrouillon(avant[1].id, mienne));
  await reprendre(g, ['funnels']);
  const apres = await etapesDe(tunnel);
  assert.deepEqual(apres.map((e) => e.id), avant.map((e) => e.id), 'aucune étape en double');
  assert.ok([...tousLesBlocs(apres[0].page.blocks)].some((b) => b.type === 'optin' && b.button === 'Send me the guide'));
  assert.deepEqual(apres[1].page, avant[1].page, 'un brouillon commencé ici garde sa page');
  assert.equal(await n('funnels'), 2);
});

test('un contact effacé ici disparaît aussi de la reprise, même en plein passage', async () => {
  const c = compteEssai(), g = new FauxSysteme(c);
  // Zoe est ici sans être encore reliée au compte ; Ana l'est depuis le premier passage.
  (c.listes['/contacts'] as object[]).push({ ...c.listes['/contacts'][0], id: 998, email: 'zoe@example.com' });
  const zoe = (await enregistrerContact({ email: 'zoe@example.com' })).contact, ana = (await contactParEmail('ana@example.com'))!;
  const id = (await commencer({ ...tout, chapters: ['contacts', 'courses'] }))!;
  await pousser(g, id);
  assert.ok(await n('import_items', `name = 'ana@example.com' and data is not null`) > 0);
  await effacerContact(ana.id);
  await effacerContact(zoe.id);
  assert.equal(await n('import_items', `(name || coalesce(data::text, '') || notes::text) ~ '(ana|zoe)@example.com'`), 0);
  await confirmer(id);
  const fin = await pousser(g, id);
  assert.equal(fin.status, 'done');
  assert.deepEqual([await contactParEmail('ana@example.com'), await contactParEmail('zoe@example.com')], [null, null], 'elles ne reviennent pas');
  assert.deepEqual([codes(await bilan(fin)).contact_efface, codes(await bilan(fin)).echec], [3, undefined], 'Eve, Ana et Zoe');
  await reprendre(g, ['contacts']);
  assert.deepEqual([await contactParEmail('ana@example.com'), await contactParEmail('zoe@example.com')], [null, null], 'au passage suivant non plus');
});

test('sur un site qui n\'ouvre que les cours, les élèves arrivent sans créer de contacts', async () => {
  await ecrireOutils('communaute');
  await q(`delete from products`);
  await q(`delete from users where not is_admin`);
  await q(`delete from contacts`);
  await q(`delete from import_items`);
  const g = new FauxSysteme(compteEssai());
  const r = await reprendre(g, ['courses']);
  assert.deepEqual([await n('products'), await n('contacts'), await n('users', 'not is_admin')], [3, 0, 4]);
  assert.deepEqual((await q<{ email: string; email_notifications: boolean }>(`select email, email_notifications from users where not is_admin order by 1`)).map((u) => [u.email, u.email_notifications]),
    [['ana@example.com', true], ['ben@example.com', false], ['cleo@example.com', false], ['reader0@example.com', true]]);
  assert.deepEqual(r.fin.chapitres.map((c) => c.chapitre), ['courses']);
  // Ni tags ni champs ici : ils ne se lisent pas, et le bilan n'en parle pas. Les contacts ne servent qu'à trouver l'adresse des membres.
  assert.deepEqual(r.fin.manques.map((c) => c.chapitre), ['courses']);
  assert.ok(!g.demandes.some((d) => ['/tags', '/contact_fields'].includes(d.chemin)));
  assert.equal(await n('import_items', `kind = 'contact'`), 0);
  // Une formation supprimée en entier revient, avec ses élèves déjà là qui gardent un seul accès.
  const ouverts = () => n('order_items i join orders o on o.uuid = i.order_uuid join products p on i.product_uuid = \'formation:\' || p.id', `p.title = 'Photo basics' and o.deleted_at is null`);
  await q(`delete from products where title = 'Photo basics'`);
  assert.equal(await ouverts(), 0);
  await reprendre(g, ['courses']);
  assert.equal(await n('products', `title = 'Photo basics'`), 1);
  assert.equal(await ouverts(), 2);
  assert.equal(await n('lessons l join products p on p.id = l.product_id', `p.title = 'Photo basics'`), 3);
  await ecrireOutils('tout');
});
