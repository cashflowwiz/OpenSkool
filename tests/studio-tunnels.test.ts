// Les tunnels : pages reçues du navigateur, ordre des étapes, inscription, double confirmation, chiffres. Base en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { q, one } from '../src/lib/db';
import { changerStatutEmail, changerStatutSms, contactParEmail, enregistrerContact, tagParNom, tagsDuContact } from '../src/lib/studio/contacts';
import { journal } from '../src/lib/studio/evenements';
import { LIMITES, contient, estSombre, lirePage, nouveauBloc, pagePourRendu, partiesDe, personnaliser, personnaliserHtml, trouverBloc, verifierPage, TYPES_BLOC, type Bloc, type Page } from '../src/lib/studio/tunnels/pages';
import { copier, deposer, dupliquer, deplacer, envoyer, inserer, modifier, ouAjouter, peutDeposer, places, positionDe, retirer } from '../src/lib/studio/tunnels/edition';
import { viser, vitesseDefilement, zoneDe, type Rect } from '../src/lib/studio/tunnels/depot';
import { annuler, debuter, poser, refaire } from '../src/lib/studio/tunnels/historique';
import { BUTS, ETAPES_PAR_BUT, pageModele, type Modele } from '../src/lib/studio/tunnels/modeles';
import { etapeSuivante } from '../src/lib/studio/tunnels/parcours';
import { creerEtape, creerTunnel, deplacerEtape, dupliquerTunnel, enregistrerBrouillon, enregistrerPage, enregistrerPrix, lireEtape, lireEtapes, lireTunnel, lireVersion, majEtape, majReglages, majTunnel, prixDeEtape, publierEtape, supprimerEtape, archiverTunnel, versions, type Etape } from '../src/lib/studio/tunnels/etapes';
import { inscrire, PIEGE, type EntreeInscription } from '../src/lib/studio/tunnels/inscription';
import { chiffresEtapes, chiffresTunnels } from '../src/lib/studio/tunnels/chiffres';
import { delaiPasse, lireCookieContact, lireProvenance, valeurCookieContact } from '../src/lib/studio/tunnels/visiteur';
import { markdownVersHtml } from '../src/lib/markdown';

const page = (blocks: unknown[], style: unknown = {}) => ({ blocks, style });
const refusee = (brut: unknown, motif: RegExp) => { const r = verifierPage(brut); assert.equal(r.ok, false); if (!r.ok) assert.match(r.erreur, motif); };

// ── Pages ───────────────────────────────────────────────────────────────────────────────────────────────────
test('une page hostile est refusée : bloc inconnu, adresse javascript:, trop gros, trop profond', () => {
  refusee('<script>', /can’t be read/);
  refusee(null, /can’t be read/);
  refusee([1, 2], /can’t be read/);
  refusee(page([{ id: 'aaaa', type: 'script', src: 'https://example.com/x.js' }]), /doesn’t exist/);
  refusee(page([{ id: 'aaaa', type: '__proto__' }]), /doesn’t exist/);
  for (const url of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'http://example.com', '//example.com', 'https://user:pass@example.com', 'https://'])
    refusee(page([{ ...nouveauBloc('button'), action: 'url', url }]), /https:\/\//);
  refusee(page([{ ...nouveauBloc('image'), url: 'javascript:alert(1)' }]), /https/);
  refusee(page([{ ...nouveauBloc('video'), url: 'https://example.com/page' }]), /YouTube/);
  refusee(page([{ ...nouveauBloc('text'), md: 'x'.repeat(LIMITES.octets + 1) }]), /too large/);
  refusee(page([{ ...nouveauBloc('text'), md: 'x'.repeat(LIMITES.texte + 1) }]), /too long/);
  refusee(page(Array.from({ length: LIMITES.blocs + 1 }, () => ({ type: 'divider' }))), /at most/);
  const section = (blocks: unknown[]) => ({ ...nouveauBloc('section'), blocks });
  refusee(page([section([section([])])]), /can’t go inside/);
  refusee(page([{ ...nouveauBloc('columns'), cols: [[{ ...nouveauBloc('columns') }], []] }]), /can’t go inside/);
  refusee(page([nouveauBloc('checkout'), nouveauBloc('checkout')]), /one order form/);
  refusee(page([nouveauBloc('receipt'), nouveauBloc('receipt')]), /one order summary/);
});

test('une page acceptée est rebâtie : rien d\'inconnu ne reste, les valeurs sont bornées', () => {
  const r = verifierPage(page([
    { type: 'heading', id: 'aaaa', text: 'Hi\u0000 there', level: 9, size: 'enorme', onclick: 'alert(1)', align: 'center' },
    { type: 'spacer', id: 'aaaa', height: 99999 },
    { type: 'section', id: 'bbbb', background: '#FFF' + '000', blocks: [{ type: 'divider' }] },
  ], { accent: 'red;}body{display:none', background: '#0A0A0A', font: 'comic', radius: 'large', width: 'wide', extra: 1 }));
  assert.ok(r.ok);
  const [t, e, s] = r.page.blocks;
  assert.deepEqual(t, { id: 'aaaa', type: 'heading', text: 'Hi there', level: 2, size: 'lg', align: 'center' });
  assert.equal(e.type === 'spacer' && e.height, 240);
  assert.notEqual(e.id, t.id); // deux blocs n'ont jamais le même identifiant
  assert.equal(s.type === 'section' && s.background, '#fff000');
  assert.deepEqual(r.page.style, { accent: '#111111', background: '#0a0a0a', font: 'system', radius: 'large', width: 'wide' });
  assert.equal(estSombre('#0a0a0a'), true);
  assert.equal(estSombre('#f5f5f7'), false);
});

test('un brouillon garde une adresse incomplète, la page en ligne et le rendu jamais', () => {
  const brut = page([{ ...nouveauBloc('image'), url: 'https://exam' }]);
  const b = lirePage(brut, { brouillon: true }).page.blocks[0];
  assert.equal(b.type === 'image' && b.url, 'https://exam');
  const c = pagePourRendu(brut).blocks[0];
  assert.equal(c.type === 'image' && c.url, '');
});

test('le formulaire demande toujours l\'e-mail, et refuse un champ inventé', () => {
  const r = lirePage(page([{ ...nouveauBloc('optin'), fields: [{ name: 'phone', label: 'Phone', required: true, country: 'FR' }, { name: 'phone' }] }]));
  const b = r.page.blocks[0];
  assert.deepEqual(b.type === 'optin' && b.fields.map((f) => [f.name, f.required]), [['phone', true], ['email', true]]);
  refusee(page([{ ...nouveauBloc('optin'), fields: [{ name: 'is_admin' }] }]), /field doesn’t exist/);
});

test('tous les modèles et tous les blocs neufs passent la validation, sans témoignage rempli', () => {
  for (const type of TYPES_BLOC) assert.equal(verifierPage(page([nouveauBloc(type)])).ok, true, type);
  const modeles = new Set<Modele>([...BUTS.flatMap((b) => ETAPES_PAR_BUT[b].map((e) => e.modele)), 'page']);
  for (const m of modeles) {
    const p = pageModele(m, 'My funnel');
    const r = verifierPage(p);
    assert.ok(r.ok, m);
    assert.deepEqual(r.page, p, m); // rien n'est perdu à l'enregistrement
    assert.equal(contient(p, 'testimonial'), false);
  }
});

test('la personnalisation échappe le nom et garde le mot de repli', () => {
  assert.equal(personnaliser('Hi {{first_name|there}}!', {}), 'Hi there!');
  assert.equal(personnaliser('Hi {{ first_name | there }}!', { first_name: 'Léa' }), 'Hi Léa!');
  assert.equal(personnaliser('{{constructor}}{{__proto__|x}}', {}), '{{__proto__|x}}'.replace('{{__proto__|x}}', '{{__proto__|x}}'));
  const html = personnaliserHtml(markdownVersHtml('Hi **{{first_name|there}}**'), { first_name: '<img src=x onerror=alert(1)>' });
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;img/);
});

test('les gestes de l\'éditeur laissent la page d\'avant intacte', () => {
  const titre = nouveauBloc('heading'), section = nouveauBloc('section'), col = nouveauBloc('columns');
  const p0: Page = { blocks: [titre], style: pageModele('page', 'x').style };
  const fige = JSON.stringify(p0);
  let p = inserer(p0, 'page', 1, section);
  p = inserer(p, section.id, 0, col);
  p = inserer(p, `${col.id}:1`, 0, nouveauBloc('text'));
  assert.equal(JSON.stringify(p0), fige);
  assert.equal(places(p).length, 4); // la page, la section, deux colonnes
  p = envoyer(p, titre.id, `${col.id}:1`);
  assert.deepEqual(positionDe(p, titre.id), { place: `${col.id}:1`, index: 1, total: 2 });
  p = deplacer(p, titre.id, -1);
  assert.equal(positionDe(p, titre.id)!.index, 0);
  // Une section ne rentre nulle part, des colonnes ne rentrent pas dans leurs propres colonnes.
  assert.equal(envoyer(p, section.id, `${col.id}:0`), p);
  assert.equal(envoyer(p, col.id, `${col.id}:0`), p);
  p = modifier(p, titre.id, { text: 'New', id: 'zzzz', type: 'text' });
  const t = trouverBloc(p, titre.id)!;
  assert.equal(t.type === 'heading' && t.text, 'New');
  const d = dupliquer(p, section.id);
  const ids = (b: Bloc): string[] => (b.type === 'section' ? [b.id, ...b.blocks.flatMap(ids)] : b.type === 'columns' ? [b.id, ...b.cols.flat().flatMap(ids)] : [b.id]);
  const tous = d.page.blocks.flatMap(ids);
  assert.equal(new Set(tous).size, tous.length);
  assert.notEqual(copier(titre).id, titre.id);
  assert.equal(retirer(d.page, section.id).blocks.length, 1);
});

test('un bouton peut mener à une partie de sa page', () => {
  const style = pageModele('page', 'x').style, form = { ...nouveauBloc('optin'), title: 'Join us' } as Bloc, titre = { ...nouveauBloc('heading'), text: 'A title that is much longer than what fits in a list' } as Bloc;
  const bas = { ...nouveauBloc('section'), blocks: [titre, form] } as Bloc, vers = (block: unknown): Bloc => ({ ...nouveauBloc('button'), action: 'block', block }) as Bloc;
  const bon = { blocks: [vers(form.id), bas], style }, formules = nouveauBloc('pricing');
  assert.ok(formules.type === 'pricing');
  const plans = { ...formules, plans: [{ ...formules.plans[0], button: 'Buy', action: 'block' as const, block: bas.id }] } as Bloc;
  assert.deepEqual(verifierPage(bon), { ok: true, page: bon }, 'le bloc visé peut être plus bas, dans une section');
  assert.deepEqual(verifierPage({ blocks: [plans, bas], style }), { ok: true, page: { blocks: [plans, bas], style } });
  for (const faux of ['gone', '', undefined, '"><script>']) {
    const v = verifierPage({ blocks: [vers(faux), bas], style });
    assert.deepEqual([v.ok, !v.ok && v.erreur], [false, 'Button: choose which part of the page it goes to.']);
  }
  // Un autre choix ne garde pas l'ancien bloc visé.
  const b = lirePage({ blocks: [{ ...vers(form.id), action: 'next' }], style }).page.blocks[0];
  assert.equal(b.type === 'button' && 'block' in b, false);
  // Les parties se nomment par leurs premiers mots ; ni filet, ni espace, ni l'intérieur des sections, sauf les formulaires et ce qui est déjà visé.
  assert.deepEqual(partiesDe({ blocks: [nouveauBloc('divider'), vers(titre.id), bas, nouveauBloc('spacer')], style }).map((x) => x.nom),
    ['Button · Continue', 'Section · A title that is much longer than what f…', 'Heading · A title that is much longer than what f…', 'Sign-up form · Join us']);
  // Une section copiée garde ses liens pour elle.
  const lien = (id: string) => `[See](#b-${id}) and [there](#b-elsewhere)`;
  const p: Page = { blocks: [{ ...bas, blocks: [vers(form.id), { ...nouveauBloc('text'), md: lien(form.id) }, form] } as Bloc], style };
  const copie = dupliquer(p, bas.id).page.blocks[1];
  assert.ok(copie.type === 'section' && copie.blocks[0].type === 'button' && copie.blocks[1].type === 'text' && copie.blocks[2].id !== form.id);
  assert.deepEqual([copie.blocks[0].block, copie.blocks[1].md], [copie.blocks[2].id, lien(copie.blocks[2].id)]);
});

test('un bloc neuf se pose près du bloc choisi, à la première place qui l\'accepte', () => {
  const titre = nouveauBloc('heading'), section = nouveauBloc('section'), col = nouveauBloc('columns'), texte = nouveauBloc('text');
  let p: Page = { blocks: [titre, section], style: pageModele('page', 'x').style };
  p = inserer(p, section.id, 0, col);
  p = inserer(p, `${col.id}:1`, 0, texte);
  assert.deepEqual(ouAjouter(p, null, 'text'), { place: 'page', index: 2 });
  assert.deepEqual(ouAjouter(p, titre.id, 'text'), { place: 'page', index: 1 });
  assert.deepEqual(ouAjouter(p, section.id, 'text'), { place: section.id, index: 1 });
  assert.deepEqual(ouAjouter(p, texte.id, 'image'), { place: `${col.id}:1`, index: 1 });
  assert.deepEqual(ouAjouter(p, texte.id, 'columns'), { place: section.id, index: 1 });
  assert.deepEqual(ouAjouter(p, texte.id, 'section'), { place: 'page', index: 2 });
});

test('annuler et refaire : les frappes d\'un même champ font un seul pas', () => {
  const p0 = pageModele('page', 'x'), t = nouveauBloc('heading');
  const p1 = inserer(p0, 'page', 0, t);
  let h = poser(debuter(p0), p1);
  h = poser(h, modifier(h.page, t.id, { text: 'A' }), 'titre', 1000);
  h = poser(h, modifier(h.page, t.id, { text: 'AB' }), 'titre', 1500);
  h = poser(h, modifier(h.page, t.id, { text: 'ABC' }), 'titre', 9000); // une pause : un autre pas
  const texte = () => { const b = trouverBloc(h.page, t.id); return b?.type === 'heading' ? b.text : null; };
  h = annuler(h); assert.equal(texte(), 'AB');
  h = annuler(h); assert.equal(texte(), 'Your heading');
  h = annuler(h); assert.equal(h.page, p0);
  assert.equal(annuler(h), h);
  h = refaire(h); h = refaire(h); assert.equal(texte(), 'AB');
  h = poser(h, modifier(h.page, t.id, { text: 'Z' })); assert.equal(h.apres.length, 0);
});

// Une page de 1000 px : un titre (0-40), une section (60-360) qui porte un texte et deux colonnes, un filet (380-400).
function pageAGlisser() {
  const titre = nouveauBloc('heading'), section = nouveauBloc('section'), texte = nouveauBloc('text'), col = nouveauBloc('columns'), image = nouveauBloc('image'), filet = nouveauBloc('divider');
  let p: Page = { blocks: [titre, section, filet], style: pageModele('page', 'x').style };
  p = inserer(p, section.id, 0, texte);
  p = inserer(p, section.id, 1, col);
  p = inserer(p, `${col.id}:0`, 0, image);
  const r = (gauche: number, droite: number, haut: number, bas: number): Rect => ({ gauche, droite, haut, bas });
  const bloc = (b: Bloc, haut: number, bas: number) => ({ id: b.id, haut, bas });
  const rs = r(0, 1000, 60, 360), rc = r(100, 900, 180, 320);
  const zones = (cols: Rect[]) => [
    zoneDe({ place: 'page', rect: r(0, 1000, 0, 420), bloc: null, colonnes: [], blocs: [bloc(titre, 0, 40), bloc(section, 60, 360), bloc(filet, 380, 400)] }),
    zoneDe({ place: section.id, rect: r(100, 900, 100, 320), bloc: rs, colonnes: [], blocs: [bloc(texte, 100, 160), bloc(col, 180, 320)] }),
    zoneDe({ place: `${col.id}:0`, rect: cols[0], bloc: rc, colonnes: cols, blocs: [bloc(image, cols[0].haut, cols[0].haut + 60)] }),
    zoneDe({ place: `${col.id}:1`, rect: cols[1], bloc: rc, colonnes: cols, blocs: [] }),
  ];
  return { p, titre, section, texte, col, image, filet, r, zones, cote: zones([r(100, 480, 180, 320), r(520, 900, 180, 230)]), pile: zones([r(100, 900, 180, 240), r(100, 900, 270, 320)]) };
}

test('glisser : la place la plus profonde qui accepte le bloc, entre les bons blocs', () => {
  const { p, titre, section, texte, col, image, filet, cote, pile } = pageAGlisser();
  const ou = (tenu: Parameters<typeof viser>[1], x: number, y: number, z = cote) => { const c = viser(p, tenu, z, x, y); return c && [c.place, c.index]; };
  assert.deepEqual(ou({ id: titre.id }, 500, 110), [section.id, 0]);
  assert.deepEqual(ou({ id: titre.id }, 500, 150), [section.id, 1]);
  assert.deepEqual(ou({ id: titre.id }, 300, 300), [`${col.id}:0`, 1]);
  assert.deepEqual(ou({ id: titre.id }, 800, 300), [`${col.id}:1`, 0]); // une colonne courte se vise jusqu'en bas
  assert.deepEqual(ou({ id: titre.id }, 300, 250, pile), [`${col.id}:0`, 1]); // empilées : chacune sa hauteur
  assert.deepEqual(ou({ id: titre.id }, 300, 262, pile), [`${col.id}:1`, 0]);
  assert.deepEqual(ou({ id: titre.id }, 500, 355), ['page', 2]); // le bord de la section : on est entre deux blocs de la page
  assert.deepEqual(ou({ id: image.id }, 500, 5000), ['page', 3]);
  assert.deepEqual(ou({ type: 'video' }, 800, 200), [`${col.id}:1`, 0]);
  // Interdit là : la place qui l'entoure prend le relais, jamais la place interdite.
  assert.deepEqual(ou({ type: 'section' }, 800, 200), ['page', 1]);
  assert.deepEqual(ou({ type: 'columns' }, 800, 300), [section.id, 2]);
  assert.deepEqual(ou({ id: section.id }, 500, 395), ['page', 3]);
  // Rien ne bougerait : pas de ligne. Un bloc tenu au-dessus de lui-même, de ses voisins immédiats ou de son propre intérieur.
  assert.equal(ou({ id: titre.id }, 500, 10), null);
  assert.equal(ou({ id: titre.id }, 500, 62), null);
  assert.equal(ou({ id: section.id }, 800, 200), null);
  assert.equal(ou({ id: col.id }, 300, 200), null);
  assert.equal(ou({ id: texte.id }, 500, 170), null);
  assert.deepEqual(ou({ id: filet.id }, 500, 5), ['page', 0]);
});

test('glisser : la ligne se dessine entre les deux blocs, à la largeur de la place', () => {
  const { p, filet, section, col, cote } = pageAGlisser();
  assert.deepEqual(viser(p, { id: filet.id }, cote, 500, 150), { place: section.id, index: 1, y: 170, gauche: 100, largeur: 800 });
  assert.deepEqual(viser(p, { id: filet.id }, cote, 800, 300), { place: `${col.id}:1`, index: 0, y: 182, gauche: 520, largeur: 380 });
  assert.equal(viser(p, { id: filet.id }, cote, 500, 5)!.y, 2); // jamais hors de la page
});

test('glisser : le dépôt fait exactement ce que la ligne montrait, en un seul pas d\'annulation', () => {
  const { p, titre, section, texte, col, image, filet, cote } = pageAGlisser();
  const fige = JSON.stringify(p);
  for (const b of [titre, section, texte, col, image, filet]) {
    for (let y = -5; y <= 430; y += 3) for (const x of [5, 300, 500, 800]) {
      const c = viser(p, { id: b.id }, cote, x, y);
      if (!c) continue;
      assert.ok(peutDeposer(p, { id: b.id }, c.place));
      const n = deposer(p, b.id, c.place, c.index);
      assert.notEqual(n, p); // une ligne montrée = un vrai déplacement
      const avant = places(p).find((z) => z.place === c.place)!.blocs.map((k) => k.id), apres = places(n).find((z) => z.place === c.place)!.blocs.map((k) => k.id);
      const suivant = avant.slice(c.index).find((k) => k !== b.id) ?? null; // le bloc sous la ligne se retrouve juste après
      assert.equal(apres[apres.indexOf(b.id) + 1] ?? null, suivant);
      const ids = (z: Page) => places(z).flatMap((k) => k.blocs.map((m) => m.id)).sort();
      assert.deepEqual(ids(n), ids(p)); // ni perte, ni double
      assert.equal(verifierPage(n).ok, true);
    }
  }
  assert.equal(JSON.stringify(p), fige);
  const n = deposer(p, titre.id, `${col.id}:1`, 0);
  const h = poser(debuter(p), n);
  assert.equal(annuler(h).page, p);
  assert.equal(poser(h, deposer(n, titre.id, `${col.id}:1`, 1)), h); // reposé au même endroit : aucun pas
});

test('glisser : un dépôt interdit ou impossible laisse la page telle quelle', () => {
  const { p, titre, section, col, filet } = pageAGlisser();
  for (const [id, place] of [[section.id, section.id], [section.id, `${col.id}:0`], [col.id, `${col.id}:1`], [titre.id, 'nulle-part'], ['inconnu', 'page']]) assert.equal(deposer(p, id, place, 0), p);
  assert.equal(peutDeposer(p, { type: 'section' }, section.id), false);
  assert.equal(peutDeposer(p, { type: 'columns' }, `${col.id}:0`), false);
  assert.deepEqual(deposer(p, titre.id, 'page', 99).blocks.map((b) => b.id), [section.id, filet.id, titre.id]);
  assert.deepEqual(deposer(p, filet.id, 'page', -4).blocks.map((b) => b.id), [filet.id, titre.id, section.id]);
});

test('glisser : le défilement s\'éveille près des bords, plus vite au bord, jamais au milieu', () => {
  assert.equal(vitesseDefilement(400, 100, 700), 0);
  assert.ok(vitesseDefilement(150, 100, 700) < 0 && vitesseDefilement(650, 100, 700) > 0);
  assert.ok(vitesseDefilement(695, 100, 700) > vitesseDefilement(650, 100, 700));
  assert.equal(vitesseDefilement(900, 100, 700), vitesseDefilement(700, 100, 700)); // passé le bord : au plus vite, pas plus
  assert.equal(vitesseDefilement(50, 100, 100), 0);
});

// ── Parcours ────────────────────────────────────────────────────────────────────────────────────────────────
const par = async (tunnel: string): Promise<Record<string, Etape>> => Object.fromEntries((await lireEtapes(tunnel)).map((e) => [e.kind, e]));

test('un tunnel de vente naît avec ses étapes, dans l\'ordre, publiées', async () => {
  const id = await creerTunnel('Media', 'sell');
  assert.notEqual((await lireTunnel(id))!.slug, 'media'); // mot pris par les routes
  assert.deepEqual((await lireEtapes(id)).map((e) => [e.kind, e.published]), [['sales', true], ['checkout', true], ['upsell', true], ['downsell', true], ['thankyou', true]]);
  assert.deepEqual((await lireEtapes(await creerTunnel('Vide', 'custom'))).length, 0);
});

test('l\'étape suivante : oui saute le downsell, non y mène, une étape dépubliée est sautée, jamais de boucle', async () => {
  const id = await creerTunnel('Sell', 'sell');
  const e = await par(id);
  assert.equal(await etapeSuivante(e.sales.id), '/f/sell/checkout');
  assert.equal(await etapeSuivante(e.checkout.id), '/f/sell/upgrade');
  assert.equal(await etapeSuivante(e.upsell.id, 'yes'), '/f/sell/thank-you');
  assert.equal(await etapeSuivante(e.upsell.id, 'no'), '/f/sell/last-offer');
  assert.equal(await etapeSuivante(e.downsell.id, 'yes'), '/f/sell/thank-you');
  assert.equal(await etapeSuivante(e.downsell.id, 'no'), '/f/sell/thank-you');
  assert.equal(await etapeSuivante(e.thankyou.id), null);

  await publierEtape(e.downsell.id, false);
  assert.equal(await etapeSuivante(e.upsell.id, 'no'), '/f/sell/thank-you');
  await publierEtape(e.upsell.id, false);
  assert.equal(await etapeSuivante(e.checkout.id), '/f/sell/thank-you');
  await publierEtape(e.thankyou.id, false);
  assert.equal(await etapeSuivante(e.checkout.id), null);
  for (const k of ['upsell', 'downsell', 'thankyou']) await publierEtape(e[k].id, true);

  // Une étape choisie plus loin est suivie ; dépubliée, on continue à partir d'elle.
  const bis = (await creerEtape(id, 'upsell', 'Second upsell'))!;
  await deplacerEtape(bis, -1); // avant la page de remerciement
  assert.deepEqual(await majReglages(e.upsell.id, { yes_step: bis, no_step: null }), { ok: true });
  assert.equal(await etapeSuivante(e.upsell.id, 'yes'), '/f/sell/second-upsell');
  assert.equal(await etapeSuivante(e.upsell.id, 'no'), '/f/sell/last-offer');
  await publierEtape(bis, false);
  assert.equal(await etapeSuivante(e.upsell.id, 'yes'), '/f/sell/thank-you');

  // L'écran refuse un retour en arrière ; un réglage devenu un retour en arrière (étapes réordonnées) est ignoré.
  assert.equal((await majReglages(bis, { no_step: e.upsell.id })).ok, false);
  assert.equal((await majReglages(bis, { no_step: bis })).ok, false);
  await q(`update funnel_steps set settings = jsonb_build_object('yes_step', $2::text, 'no_step', $1::text) where id = $1::uuid`, [e.downsell.id, e.upsell.id]);
  assert.equal(await etapeSuivante(e.downsell.id, 'yes'), '/f/sell/thank-you');
  assert.equal(await etapeSuivante(e.downsell.id, 'no'), '/f/sell/thank-you');

  // Un tunnel pas encore publié : l'administrateur qui l'essaie passe d'une étape à l'autre, un visiteur non.
  for (const k of ['sales', 'checkout']) await publierEtape(e[k].id, false);
  assert.deepEqual([await etapeSuivante(e.sales.id), await etapeSuivante(e.sales.id, undefined, true)], ['/f/sell/upgrade', '/f/sell/checkout']);

  assert.equal(await etapeSuivante('pas-un-id'), null);
  await archiverTunnel(id, true);
  assert.equal(await etapeSuivante(e.sales.id), null);
});

test('une copie mène à ses propres étapes, pas à celles de l\'original', async () => {
  const id = await creerTunnel('Copy me', 'sell');
  const e = await par(id);
  await majReglages(e.upsell.id, { yes_step: e.thankyou.id, no_step: null });
  assert.equal((await majTunnel(id, { name: 'Copy me', slug: 'copy-me', deadline: { days: 3, redirect_step: e.thankyou.id } })).ok, true);
  const p = (await lireEtape(e.sales.id))!.page;
  const r = await enregistrerPage(e.sales.id, { ...p, blocks: [...p.blocks, { ...nouveauBloc('button'), action: 'step', step: e.thankyou.id }] }, null);
  assert.equal(r.ok, true);
  const copie = (await dupliquerTunnel(id))!;
  const f = await par(copie);
  assert.equal(f.upsell.settings.yes_step, f.thankyou.id);
  assert.equal((await lireTunnel(copie))!.settings.deadline!.redirect_step, f.thankyou.id);
  assert.equal(JSON.stringify((await lireEtape(f.sales.id))!.page).includes(e.thankyou.id), false);
  assert.equal(await etapeSuivante(f.upsell.id, 'yes'), '/f/copy-me-copy/thank-you');
});

test('adresses : jamais deux fois la même, jamais un mot pris', async () => {
  const a = await creerTunnel('Same', 'audience'), b = await creerTunnel('Same', 'audience');
  assert.notEqual((await lireTunnel(a))!.slug, (await lireTunnel(b))!.slug);
  assert.equal((await majTunnel(b, { name: 'B', slug: 'same', deadline: null })).ok, false);
  assert.equal((await majTunnel(b, { name: 'B', slug: 'vue', deadline: null })).ok, false);
  const [o, t] = await lireEtapes(a);
  assert.equal((await majEtape(o.id, 'X', t.slug)).ok, false);
  await supprimerEtape(t.id);
  assert.equal((await majEtape(o.id, 'X', t.slug)).ok, true);
});

// ── Pages enregistrées ──────────────────────────────────────────────────────────────────────────────────────
test('enregistrer met en ligne, garde chaque version et efface le brouillon', async () => {
  const id = await creerTunnel('Versions', 'audience');
  const [e] = await lireEtapes(id);
  const depart = (await lireEtape(e.id))!.page;
  const neuve = { ...depart, blocks: [nouveauBloc('heading')] };
  assert.ok(await enregistrerBrouillon(e.id, neuve));
  let lue = (await lireEtape(e.id))!;
  assert.equal(lue.draft!.blocks.length, 1);
  assert.deepEqual(lue.page, depart); // la page en ligne n'a pas bougé
  assert.ok(await enregistrerBrouillon(e.id, depart)); // tout annulé : plus de brouillon
  assert.equal((await lireEtape(e.id))!.draft_at, null);
  assert.ok(await enregistrerBrouillon(e.id, neuve));
  assert.equal((await enregistrerPage(e.id, neuve, null)).ok, true);
  assert.equal((await enregistrerPage(e.id, neuve, null)).ok, true); // rien n'a changé : pas de version de plus
  lue = (await lireEtape(e.id))!;
  assert.equal(lue.draft, null);
  const v = await versions(e.id);
  assert.equal(v.length, 2);
  assert.deepEqual(await lireVersion(e.id, v[1].id), depart);
  const [autre] = await lireEtapes(await creerTunnel('Autre', 'audience'));
  assert.equal(await lireVersion(autre.id, v[1].id), null); // la version d'une autre étape ne se lit pas

  const r = await enregistrerPage(e.id, { blocks: [nouveauBloc('checkout')] }, null);
  assert.equal(r.ok, false);
  assert.equal((await enregistrerPage(e.id, { blocks: [nouveauBloc('receipt')] }, null)).ok, false); // la commande payée : sur le merci seulement
  const s = await enregistrerPage(e.id, { blocks: [{ ...nouveauBloc('button'), action: 'step', step: autre.id }] }, null);
  assert.equal(s.ok, false); // un bouton ne mène qu'à une étape du même tunnel
});

test('les prix d\'une étape se relisent en base : archivé, inconnu ou d\'une autre devise, refusés', async () => {
  const e = await par(await creerTunnel('Prix', 'sell'));
  const [o] = await q<{ id: string }>(`insert into offers (name) values ('Course') returning id`);
  const prix = async (cents: number, devise = 'USD') => (await one<{ id: string }>(`insert into prices (offer_id, type, amount_cents, currency) values ($1, 'one_time', $2, $3) returning id`, [o.id, cents, devise]))!.id;
  const [a, b, eur, vieux] = [await prix(4900), await prix(1900), await prix(1900, 'EUR'), await prix(100)];
  await q(`update prices set archived_at = now() where id = $1`, [vieux]);
  const bump = (price_id: string) => ({ price_id, headline: 'Add it', description: '' });
  assert.equal((await enregistrerPrix(e.checkout.id, { main: [a], bumps: [bump(b)] })).ok, true);
  assert.deepEqual((await prixDeEtape(e.checkout.id)).map((p) => [p.price_id, p.role]), [[a, 'main'], [b, 'bump']]);
  for (const bad of [{ main: [vieux], bumps: [] }, { main: [a], bumps: [bump(eur)] }, { main: [a], bumps: [bump(a)] }, { main: [], bumps: [bump(b)] }, { main: ['nope'], bumps: [] }])
    assert.equal((await enregistrerPrix(e.checkout.id, bad)).ok, false);
  assert.equal((await prixDeEtape(e.checkout.id)).length, 2); // un refus ne change rien
  assert.equal((await enregistrerPrix(e.upsell.id, { main: [a, b], bumps: [] })).ok, false);
  assert.equal((await enregistrerPrix(e.sales.id, { main: [a], bumps: [] })).ok, false);
});

// ── Inscription ─────────────────────────────────────────────────────────────────────────────────────────────
let ip = 0;
async function formulaire(nom: string, reglages: Parameters<typeof majReglages>[1] = {}, champs?: unknown[]) {
  const id = await creerTunnel(nom, 'audience');
  const [o] = await lireEtapes(id);
  assert.equal((await majReglages(o.id, reglages)).ok, true);
  const bloc = { ...nouveauBloc('optin'), ...(champs ? { fields: champs } : {}) };
  const r = await enregistrerPage(o.id, { blocks: [bloc] }, null);
  assert.ok(r.ok);
  const b = r.page.blocks[0];
  return (valeurs: Record<string, string>, plus: Partial<EntreeInscription> = {}) => inscrire({
    etapeId: o.id, blocId: b.id, ip: `10.0.0.${++ip % 250}`, userAgent: 'test', touch: null, affiliateId: null, ...plus,
    valeurs: Object.fromEntries(Object.entries(valeurs).map(([k, v]) => [/^(sms_|note_|confirm)/.test(k) ? k : `f_${k}`, v])),
  });
}
const types = async (id: string) => (await journal(id)).map((e) => e.type);

test('une inscription crée le contact, pose les tags, garde la preuve et mène à la suite ; rejouée, rien ne double', async () => {
  const tag = await tagParNom('Lead');
  const envoyer2 = await formulaire('Guide', { tags: [tag.id, '00000000-0000-0000-0000-000000000000'] });
  const touch = lireProvenance('/f/guide?utm_source=news&utm_campaign=dec', 'https://example.org/post?secret=1', 'shop.example.com');
  const r = await envoyer2({ email: 'Lea@Example.com', first_name: 'Léa' }, { touch });
  assert.ok(r.ok);
  assert.deepEqual(r.suite, { type: 'adresse', adresse: '/f/guide/thank-you' });
  assert.equal(r.saisie, null); // créé par lui : reconnu en entier
  const c = (await contactParEmail('lea@example.com'))!;
  assert.equal(c.first_name, 'Léa');
  assert.equal(c.email_status, 'active');
  assert.equal(c.first_touch!.utm_source, 'news');
  assert.equal(c.first_touch!.referrer, 'https://example.org/post');
  assert.deepEqual((await tagsDuContact(c.id)).map((t) => t.name), ['Lead']);
  const r2 = await envoyer2({ email: 'lea@example.com', first_name: 'Léa' });
  assert.ok(r2.ok);
  const t = await types(c.id);
  assert.equal(t.filter((x) => x === 'form.submitted').length, 1);
  assert.equal(t.filter((x) => x === 'tag.added').length, 1);
  const preuves = await q<{ wording: string; channel: string; ip_hash: string }>(`select * from consents where contact_id = $1`, [c.id]);
  assert.equal(preuves.length, 1);
  assert.match(preuves[0].wording, /agree to receive our emails/);
  const e = (await journal(c.id)).find((x) => x.type === 'form.submitted')!;
  assert.equal('double_optin' in e.data, false);
  assert.equal(e.data.funnel, 'Guide');
});

test('double confirmation : le contact attend, l\'événement porte la séquence ; un contact confirmé n\'attend plus jamais', async () => {
  const [s] = await q<{ id: string }>(`insert into sequences (name) values ('Welcome') returning id`);
  const envoyer2 = await formulaire('Double', { double_optin: true, sequence: s.id });
  assert.ok((await envoyer2({ email: 'hugo@example.com' })).ok);
  let c = (await contactParEmail('hugo@example.com'))!;
  assert.equal(c.email_status, 'unconfirmed');
  let e = (await journal(c.id)).find((x) => x.type === 'form.submitted')!;
  assert.equal(e.data.double_optin, true);
  assert.equal(e.data.sequence, s.id);

  await changerStatutEmail(c.id, 'active');
  await q(`delete from rate_limits`);
  assert.ok((await envoyer2({ email: 'hugo@example.com' })).ok);
  c = (await contactParEmail('hugo@example.com'))!;
  assert.equal(c.email_status, 'active');
  e = (await journal(c.id)).filter((x) => x.type === 'form.submitted')[0];
  assert.equal('double_optin' in e.data, false);
});

test('un désinscrit qui se réinscrit redevient actif ; une adresse en erreur ou une plainte, non', async () => {
  const simple = await formulaire('Retour');
  const double = await formulaire('Retour double', { double_optin: true });
  const { contact } = await enregistrerContact({ email: 'ines@example.com' });
  await changerStatutEmail(contact.id, 'unsubscribed');
  assert.ok((await simple({ email: 'ines@example.com' })).ok);
  assert.equal((await contactParEmail('ines@example.com'))!.email_status, 'active');

  // Confirmé autrefois, désinscrit, puis réinscrit par une étape à double confirmation : actif, jamais « unconfirmed ».
  const d = (await enregistrerContact({ email: 'jade@example.com', unconfirmed: true })).contact;
  await changerStatutEmail(d.id, 'active');
  await changerStatutEmail(d.id, 'unsubscribed');
  assert.ok((await double({ email: 'jade@example.com' })).ok);
  assert.equal((await contactParEmail('jade@example.com'))!.email_status, 'active');

  for (const statut of ['bounced', 'complained'] as const) {
    const x = (await enregistrerContact({ email: `${statut}@example.com` })).contact;
    await changerStatutEmail(x.id, statut);
    assert.ok((await simple({ email: `${statut}@example.com` })).ok);
    assert.equal((await contactParEmail(`${statut}@example.com`))!.email_status, statut);
  }
});

test('SMS : rien sans la case cochée, le texte exact est gardé, le pays n\'est jamais supposé', async () => {
  const envoyer2 = await formulaire('Sms', {}, [{ name: 'email' }, { name: 'phone', label: 'Phone', required: true }]);
  const sans = await envoyer2({ email: 'noa@example.com', phone: '06 12 34 56 78' });
  assert.equal(!sans.ok && sans.erreur, 'Choose the country of your phone number.');
  assert.equal(await contactParEmail('noa@example.com'), null);
  assert.ok((await envoyer2({ email: 'noa@example.com', phone: '06 12 34 56 78', phone_country: 'FR' })).ok);
  // Chacun tape son numéro comme chez lui : en Côte d'Ivoire, le zéro du début en fait partie.
  assert.ok((await envoyer2({ email: 'awa@example.com', phone: '07 01 23 45 67', phone_country: 'CI' })).ok);
  assert.equal((await contactParEmail('awa@example.com'))!.phone, '+2250701234567');
  const court = await envoyer2({ email: 'awa@example.com', phone: '07 01', phone_country: 'CI' });
  assert.equal(!court.ok && court.erreur, 'Enter a valid phone number.');
  let c = (await contactParEmail('noa@example.com'))!;
  assert.equal(c.phone, '+33612345678');
  assert.equal(c.sms_status, 'none');
  assert.equal((await envoyer2({ email: 'noa@example.com', phone: '+33612345678', sms_ok: 'on', sms_montre: 'I sign anything' })).ok, false);
  assert.ok((await envoyer2({ email: 'noa@example.com', phone: '+33612345678', sms_ok: 'on' })).ok);
  c = (await contactParEmail('noa@example.com'))!;
  assert.equal(c.sms_status, 'opted_in');
  const p = await one<{ wording: string }>(`select wording from consents where contact_id = $1 and channel = 'sms'`, [c.id]);
  assert.match(p!.wording, /Reply STOP to opt out/);
});

test('champs personnalisés, champ requis, champ piège, étape fermée, débit', async () => {
  await q(`insert into contact_fields (key, label, type, options) values ('size', 'Size', 'select', '["S","M"]'), ('terms', 'Terms', 'checkbox', '[]')`);
  const envoyer2 = await formulaire('Champs', {}, [{ name: 'email' }, { name: 'custom:size', label: 'Size', required: true }, { name: 'custom:terms', label: 'Terms', required: true }]);
  assert.equal((await envoyer2({ email: 'zoe@example.com', 'custom:size': 'XL', 'custom:terms': 'on' })).ok, false);
  assert.equal((await envoyer2({ email: 'zoe@example.com', 'custom:size': 'M' })).ok, false);
  assert.ok((await envoyer2({ email: 'zoe@example.com', 'custom:size': 'M', 'custom:terms': 'on', 'custom:secret': 'x' })).ok);
  assert.deepEqual((await contactParEmail('zoe@example.com'))!.fields, { size: 'M', terms: true });

  const robot = await envoyer2({ email: 'bot@example.com', [PIEGE]: 'hello' });
  assert.ok(robot.ok && robot.contact === null);
  assert.equal(await contactParEmail('bot@example.com'), null);
  assert.equal((await envoyer2({ email: 'pas un mail' })).ok, false);

  await q(`update funnel_steps set published = false where kind = 'optin'`);
  assert.equal((await envoyer2({ email: 'late@example.com', 'custom:size': 'M', 'custom:terms': 'on' })).ok, false);
  await q(`update funnel_steps set published = true`);
  await q(`delete from rate_limits`);
  let refuses = 0;
  for (let i = 0; i < 32; i++) if (!(await envoyer2({ email: `p${i}@example.com`, 'custom:size': 'M', 'custom:terms': 'on' }, { ip: '9.9.9.9' })).ok) refuses++;
  assert.equal(refuses, 2);
});

test('après l\'inscription : une adresse https ou un message, jamais une adresse piégée', async () => {
  const id = await creerTunnel('Suite', 'audience');
  const [o] = await lireEtapes(id);
  assert.equal((await majReglages(o.id, { after_optin: 'url', redirect_url: 'javascript:alert(1)' })).ok, false);
  assert.equal((await majReglages(o.id, { after_optin: 'message', message: ' ' })).ok, false);
  const ailleurs = await formulaire('Suite url', { after_optin: 'url', redirect_url: 'https://example.com/next' });
  const r = await ailleurs({ email: 'a@example.com' });
  assert.deepEqual(r.ok && r.suite, { type: 'adresse', adresse: 'https://example.com/next' });
  const message = await formulaire('Suite message', { after_optin: 'message', message: 'See you soon' });
  const m = await message({ email: 'a@example.com' });
  assert.deepEqual(m.ok && m.suite, { type: 'message', message: 'See you soon' });
});

test('taper l\'e-mail d\'un autre ne montre ni son nom, ni son téléphone, ni son jeton', async () => {
  const { contact } = await enregistrerContact({ email: 'victime@example.com', first_name: 'Rose', phone: '+33611111111', fields: { size: 'S' } });
  const envoyer2 = await formulaire('Vol');
  const r = await envoyer2({ email: 'victime@example.com' });
  assert.ok(r.ok);
  const v = valeurCookieContact(r.contact!, r.saisie);
  assert.equal(v.includes(contact.token), false);
  const lu = (await lireCookieContact(v))!;
  assert.equal(lu.contact.id, contact.id);
  assert.deepEqual([lu.contact.first_name, lu.contact.phone, lu.contact.fields], [null, null, {}]);
  const [a, , , d] = v.split('.');
  const faux = Buffer.from(JSON.stringify(['Rose', null, null])).toString('base64url');
  assert.equal(await lireCookieContact([a, contact.id, faux, d].join('.')), null);
  assert.equal((await lireCookieContact(contact.token))!.contact.first_name, 'Rose');
});

// ── Délai, chiffres ─────────────────────────────────────────────────────────────────────────────────────────
test('le délai ferme la vente, pas le remerciement ni sa propre étape d\'arrivée', () => {
  const delai = { days: 3, redirect_step: 'fin' }, jour = 86400e3, t = Date.now();
  const debut = new Date(t - 3 * jour);
  assert.equal(delaiPasse({ id: 'a', kind: 'sales' }, delai, debut, t), true);
  assert.equal(delaiPasse({ id: 'a', kind: 'checkout' }, delai, debut, t), true);
  assert.equal(delaiPasse({ id: 'a', kind: 'sales' }, delai, new Date(t - 3 * jour + 1000), t), false);
  assert.equal(delaiPasse({ id: 'fin', kind: 'page' }, delai, debut, t), false);
  assert.equal(delaiPasse({ id: 'a', kind: 'thankyou' }, delai, debut, t), false);
  assert.equal(delaiPasse({ id: 'a', kind: 'upsell' }, delai, debut, t), false);
  assert.equal(delaiPasse({ id: 'a', kind: 'sales' }, delai, null, t), false);
  assert.equal(delaiPasse({ id: 'a', kind: 'sales' }, null, debut, t), false);
});

test('les chiffres : visiteurs uniques, passages, ventes, argent encaissé net des remboursements', async () => {
  const id = await creerTunnel('Chiffres', 'sell');
  const e = await par(id);
  const vue = (s: string, v: string, min: number) => q(`insert into page_views (step_id, visitor, at) values ($1, $2, now() - make_interval(mins => $3))`, [s, v, min]);
  await vue(e.sales.id, 'a', 50); await vue(e.sales.id, 'a', 49); await vue(e.sales.id, 'b', 40); await vue(e.sales.id, 'c', 30); await vue(e.sales.id, 'd', 20);
  await vue(e.checkout.id, 'a', 45); await vue(e.checkout.id, 'b', 35);
  await vue(e.upsell.id, 'a', 44); await vue(e.thankyou.id, 'a', 43); // oui à l'upsell : le downsell est sauté
  await q(`insert into page_views (step_id, visitor, at) values ($1, 'vieux', now() - interval '40 days')`, [e.sales.id]);

  const { contact } = await enregistrerContact({ email: 'client@example.com' });
  const vente = async (statut: string, items: [string, string, number, number, string?][], charges: [string, number, number, string][], devise = 'USD') => {
    const [s] = await q<{ id: string }>(`insert into sales (contact_id, funnel_id, provider, currency, status) values ($1,$2,'essai',$3,$4) returning id`, [contact.id, id, devise, statut]);
    for (const [step, role, cents, remise, etat = 'paid'] of items) await q(`insert into sale_items (sale_id, step_id, role, title, amount_cents, discount_cents, status) values ($1,$2,$3,'x',$4,$5,$6)`, [s.id, step, role, cents, remise, etat]);
    for (const [kind, cents, rendu, st] of charges) await q(`insert into charges (sale_id, kind, amount_cents, refunded_cents, currency, status) values ($1,$2,$3,$4,$5,$6)`, [s.id, kind, cents, rendu, devise, st]);
  };
  await vente('paid', [[e.checkout.id, 'main', 10000, 1000], [e.checkout.id, 'bump', 1000, 0], [e.upsell.id, 'upsell', 5000, 0]], [['initial', 10000, 0, 'succeeded'], ['upsell', 5000, 0, 'succeeded'], ['renewal', 10000, 0, 'succeeded']]);
  // Le downsell refusé par la banque n'est pas une vente.
  await vente('partially_refunded', [[e.checkout.id, 'main', 4000, 0], [e.downsell.id, 'downsell', 3000, 0, 'failed']], [['initial', 4000, 1000, 'partially_refunded']]);
  await vente('refunded', [[e.checkout.id, 'main', 7000, 0]], [['initial', 7000, 7000, 'refunded']]);
  await vente('pending', [[e.checkout.id, 'main', 7000, 0]], []);
  await vente('paid', [[e.checkout.id, 'main', 2000, 0]], [['initial', 2000, 0, 'succeeded']], 'EUR');

  const c = await chiffresEtapes(id, 30);
  assert.deepEqual([c.get(e.sales.id)!.visiteurs, c.get(e.sales.id)!.passes], [4, 2]);
  assert.deepEqual([c.get(e.checkout.id)!.visiteurs, c.get(e.checkout.id)!.passes], [2, 1]);
  assert.deepEqual([c.get(e.upsell.id)!.visiteurs, c.get(e.upsell.id)!.passes], [1, 1]);
  assert.equal(c.get(e.downsell.id), undefined);
  assert.equal(c.get(e.checkout.id)!.ventes, 3);
  assert.deepEqual(c.get(e.checkout.id)!.revenu, [{ devise: 'EUR', cents: 2000 }, { devise: 'USD', cents: 13000 }]);
  assert.deepEqual(c.get(e.upsell.id)!.revenu, [{ devise: 'USD', cents: 5000 }]);
  const t = (await chiffresTunnels([id], 30)).get(id)!;
  assert.equal(t.visiteurs, 4);
  assert.equal(t.ventes, 3);
  assert.deepEqual(t.revenu, [{ devise: 'EUR', cents: 2000 }, { devise: 'USD', cents: 18000 }]);
  assert.equal((await chiffresEtapes(id, 90)).get(e.sales.id)!.visiteurs, 5);
});

test('les inscrits se comptent une fois par contact', async () => {
  const envoyer2 = await formulaire('Compte');
  await envoyer2({ email: 'un@example.com' }); await envoyer2({ email: 'deux@example.com' });
  await q(`delete from rate_limits`);
  await envoyer2({ email: 'un@example.com' });
  const f = await one<{ id: string }>(`select id from funnels where slug = 'compte'`);
  assert.equal((await chiffresTunnels([f!.id])).get(f!.id)!.inscrits, 2);
  assert.equal([...(await chiffresEtapes(f!.id, 7)).values()][0].inscrits, 2);
});

test('la provenance : un site d\'avant extérieur compte, le nôtre non', () => {
  assert.equal(lireProvenance('/f/x', 'https://shop.example.com/f/y', 'shop.example.com').referrer, undefined);
  assert.equal(lireProvenance('/f/x', 'javascript:alert(1)', 'shop.example.com').referrer, undefined);
  const p = lireProvenance('/f/x?utm_medium=cpc', '', 'shop.example.com');
  assert.deepEqual([p.utm_medium, p.landing], ['cpc', '/f/x']);
  assert.equal(lireProvenance('', '', 'shop.example.com').landing, undefined); // rien de connu, rien d'inventé
});

test('l\'accord SMS donné sur une ancienne version de la page garde le texte que le visiteur a lu', async () => {
  const id = await creerTunnel('Texte', 'audience');
  const [o] = await lireEtapes(id);
  const bloc = { ...nouveauBloc('optin'), sms_text: 'Old words', fields: [{ name: 'email' }, { name: 'phone', label: 'Phone', required: false }] } as Bloc;
  await enregistrerPage(o.id, { blocks: [bloc] }, null);
  await enregistrerPage(o.id, { blocks: [{ ...bloc, sms_text: 'New words' }] }, null);
  const r = await inscrire({ etapeId: o.id, blocId: bloc.id, ip: '1.1.1.1', userAgent: null, touch: null, affiliateId: null,
    valeurs: { f_email: 'lu@example.com', f_phone: '+33622222222', sms_ok: 'on', sms_montre: 'Old words' } });
  assert.ok(r.ok);
  assert.equal((await one<{ wording: string }>(`select wording from consents where contact_id = $1 and channel = 'sms'`, [r.contact!.id]))!.wording, 'Old words');
  await changerStatutSms(r.contact!.id, 'opted_out');
});
