// Quitter systeme.io : ses pages, ses textes et ses réglages dans notre écriture. Ni base ni réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownVersHtml } from '../src/lib/markdown';
import { adresseEntiere, htmlVersMarkdown, lireHtml, texteDe } from '../src/lib/studio/reprise/html';
import { codeAjoute, couleurVue, etatDeLaPage, traduirePage, type ContextePage, type PageTraduite } from '../src/lib/studio/reprise/page';
import { Carnet } from '../src/lib/studio/reprise/phrases';
import { monter, sansRien } from '../src/lib/studio/reprise/regles';
import {
  adresseNue, ceQueVend, cleDeChamp, personnel, traduireAcces, traduireAction, traduireCode, traduireContact, traduireDeclencheurs, traduireMail, traduireNumerique, traduirePrix, traduireRythme, type Champs,
} from '../src/lib/studio/reprise/traduire';
import { lirePage, seConfond, tousLesBlocs, type Bloc } from '../src/lib/studio/tunnels/pages';
import { pagePublique } from './faux-systeme';

const CHAMPS: Champs = new Map([['camera', { cle: 'camera', ici: null }]]);
const page = (noeuds: Parameters<typeof pagePublique>[0], genre: ContextePage['genre'] = 'optin', o: Parameters<typeof pagePublique>[1] = {}): PageTraduite =>
  traduirePage(etatDeLaPage(pagePublique(noeuds, o))!, { genre, champs: new Map([['camera', 'custom:camera']]), personnel: (t) => personnel(t, CHAMPS) });
const codes = (p: { notes: { c: string }[] }) => p.notes.map((n) => n.c);
const types = (b: Bloc[]): unknown[] => b.map((x) => (x.type === 'section' ? ['section', ...types(x.blocks)] : x.type === 'columns' ? ['columns', ...x.cols.map(types)] : x.type));

test('une page garde ses titres, ses textes, ses colonnes et ses questions', () => {
  const p = page([
    { type: 'Section', backgroundColor: 'rgba(20, 20, 20, 1)', enfants: [{ type: 'Headline', content: '<h1>Two<br>lines</h1>', fontSize: 48, textAlign: 'center' }] },
    { type: 'Section', enfants: [{ type: 'Row', enfants: [
      { type: 'Column', size: 8, enfants: [{ type: 'Text', content: '<p>One <b>bold</b> word.</p><p>Second.</p>' }] },
      { type: 'Column', size: 4, enfants: [{ type: 'BulletList', content: '<ul><li>First</li><li>Second &amp; last</li></ul>', listItemClassName: 'fas fa-check' }] },
    ] }] },
    { type: 'Faq', enfants: [{ type: 'FaqItem', title: 'Is it long?', enfants: [{ type: 'Text', content: '<p>No, <i>two hours</i>.</p>' }] }] },
    { type: 'RawHtml', html: '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>' },
    { type: 'Countdown', countdownType: 'delay', hours: 2 },
  ], 'sales');
  assert.deepEqual(types(p.blocks), [['section', 'heading'], ['section', ['columns', ['text'], ['bullets']]], 'faq', 'video', 'countdown']);
  const [s, d, f, , r] = p.blocks, c = d.type === 'section' ? d.blocks[0] : d;
  assert.ok(s.type === 'section' && s.background === '#141414' && s.blocks[0].type === 'heading' && s.blocks[0].text === 'Two\nlines' && s.blocks[0].level === 1);
  assert.ok(c.type === 'columns' && c.ratio === '2-1' && c.cols[0][0].type === 'text' && c.cols[0][0].md === 'One **bold** word.\n\nSecond.');
  assert.ok(c.type === 'columns' && c.cols[1][0].type === 'bullets' && c.cols[1][0].items[1] === 'Second & last');
  assert.ok(f.type === 'faq' && f.items[0].a === 'No, *two hours*.');
  assert.ok(r.type === 'countdown' && r.mode === 'visitor' && r.minutes === 120);
  assert.deepEqual(codes(p), []);
});

test('une fenêtre laisse son formulaire dans la page, et chaque sorte d\'étape a sa pièce', () => {
  const p = page([{ type: 'Section', enfants: [{ type: 'Button', text: 'Get it', action: 'showPopup', popup: 'gone' }] }]);
  assert.deepEqual([types(p.blocks), codes(p)], [[['section', 'button']], ['bouton_lien']], 'un bouton dont la fenêtre a disparu reste, et se signale');
  const etat = etatDeLaPage(pagePublique([{ type: 'Button', text: 'Get it', action: 'showPopup', popup: 'fen' }]))!;
  const entites = (etat.page as { entities: Record<string, unknown> }).entities;
  entites.fen = { id: 'fen', type: 'Popup', childIds: ['ch', 'bt'] };
  entites.ch = { id: 'ch', type: 'Field', slug: 'email', parentId: 'fen' };
  entites.bt = { id: 'bt', type: 'Button', action: 'sendForm', text: 'Send', redirectionType: 'customUrl', urlRedirect: 'http://example.com/next', parentId: 'fen' };
  const q = traduirePage(etat, { genre: 'optin', champs: new Map(), personnel: (t) => t });
  assert.ok(q.blocks[0].type === 'optin' && q.blocks[0].button === 'Send');
  assert.deepEqual([q.reglages.after_optin, q.reglages.redirect_url], ['url', 'https://example.com/next']);
  assert.deepEqual(codes(q).sort(), ['fenetre', 'lien_http']);
  assert.deepEqual(page([{ type: 'Field', slug: 'phone_number' }, { type: 'Field', slug: 'email' }, { type: 'Field', slug: 'vat_number' }, { type: 'Field', slug: 'company_name', placeholder: 'Company' }], 'checkout').notes.map((n) => n.v), ['Phone', 'vat number', 'Company'], 'une question sans mots se nomme quand même');
  // Ouverte de quatre endroits, elle est une fois dans la page : au premier qui n'est pas dans le haut de page. Les autres y mènent.
  const ouvrir = (text: string, popup = 'fen'): Element => ({ type: 'Button', text, action: 'showPopup', popup });
  const col = (...enfants: Element[]): Element => ({ type: 'Column', size: 6, enfants });
  const haut = section({}, { type: 'Row', enfants: [col({ type: 'Image', externalUrl: 'https://img.example.com/logo.png' }), col(ouvrir('Top'))] });
  const fenetres = (noeuds: Element[], genre: ContextePage['genre'] = 'sales') => {
    const e = etatDeLaPage(pagePublique(noeuds))!, popup = (id: string, childIds: string[]) => ({ id, type: 'Popup', childIds });
    Object.assign((e.page as { entities: Record<string, unknown> }).entities, { fen: popup('fen', ['t', 'ch', 'bt']), t: { id: 't', type: 'Headline', content: 'Book a call' }, ch: entites.ch, bt: entites.bt, deux: popup('deux', ['s', 'v']), s: { id: 's', ...mots('Our hours') }, v: { id: 'v', ...ouvrir('Book') } });
    return traduirePage(e, { genre, champs: new Map(), personnel: (x) => x });
  };
  const r = fenetres([haut, section({}, mots('Welcome'), ouvrir('First')), section({}, mots('Again'), ouvrir('Second')), section({}, { type: 'Image', externalUrl: 'https://img.example.com/a.png', popupId: 'fen' })]);
  assert.deepEqual(types(r.blocks), [['section', ['columns', ['image'], ['button']]], ['section', 'text', 'heading', 'optin'], ['section', 'text', 'button'], ['section', 'image']]);
  const boutons = (x: PageTraduite) => [...tousLesBlocs(x.blocks)].flatMap((b) => (b.type === 'button' ? [[b.label, b.action, b.block]] : []));
  assert.deepEqual(boutons(r), ['Top', 'Second'].map((l) => [l, 'block', blocDe(r, 'heading')!.id]));
  assert.deepEqual(r.notes, [{ c: 'lien_http' }, { c: 'fenetre', v: 'First' }]);
  // Rien d'autre que le haut de page ne l'ouvre, ou c'est une autre fenêtre : à la fin.
  const f = fenetres([haut, section({}, mots('Welcome'), ouvrir('Hours', 'deux'))]);
  assert.deepEqual(types(f.blocks), [['section', ['columns', ['image'], ['button']]], ['section', 'text', 'text', 'button'], 'heading', 'optin']);
  assert.deepEqual(boutons(f), ['Top', 'Book'].map((l) => [l, 'block', blocDe(f, 'heading')!.id]));
  // Le bon de commande, l'offre et le reçu n'apparaissent qu'une fois, là où ils ont un sens.
  const pieces = [{ type: 'PaymentButton', text: 'Pay' }, { type: 'PaymentButton', text: 'Pay' }, { type: 'UpsellAgreeButton', text: 'Yes' }, { type: 'UpsellDisagreeButton', text: 'No' }, { type: 'OrderSummary' }];
  assert.deepEqual(types(page(pieces, 'checkout').blocks), ['checkout']);
  assert.deepEqual(types(page(pieces, 'upsell').blocks), ['offer']);
  assert.deepEqual(types(page(pieces, 'thankyou').blocks), ['receipt']);
  assert.deepEqual(types(page([], 'checkout').blocks), ['checkout'], 'sans lui, la page ne vendrait rien');
});

type Element = Parameters<typeof pagePublique>[0][number];
const section = (o: Omit<Element, 'type'>, ...enfants: Element[]): Element => ({ ...o, type: 'Section', enfants });
const rangee = (...cols: [number, ...Element[]][]): Element => ({ type: 'Row', enfants: cols.map(([size, ...enfants]) => ({ type: 'Column', size, enfants })) });
const mots = (content: string, o: Omit<Element, 'type'> = {}): Element => ({ ...o, type: 'Text', content: `<p>${content}</p>` });
const blocDe = <T extends Bloc['type']>(p: PageTraduite, type: T, n = 0) => [...tousLesBlocs(p.blocks)].filter((b): b is Extract<Bloc, { type: T }> => b.type === type)[n];

test('une page garde ses largeurs, ses alignements et la taille de ses images', () => {
  const image = (o: Omit<Element, 'type'>): Element => ({ type: 'Image', externalUrl: 'https://img.example.com/a.png', ...o });
  const p = page([
    section({ contentWidth: 'wide' }, mots('Across'), image({ width: 280 })),
    section({ contentWidth: 'wide', padding: { paddingTop: 100, paddingBottom: 100 } }, rangee([6, mots('Left', { textAlign: 'left' })], [6, image({ width: 270, alignSelf: 'flex-end' })])),
    section({ contentWidth: 'extraSmall' }, mots('Tight')),
    section({ contentWidth: 'wide' }, rangee([1], [10, mots('Empty columns are margins')], [1])),
  ], 'sales');
  assert.equal(p.style.width, 'wide', 'la largeur de la plupart des sections');
  assert.deepEqual(p.blocks.map((b) => b.type === 'section' && [b.width, b.padding]), [['page', 'sm'], ['page', 'lg'], ['narrow', 'sm'], ['normal', 'sm']]);
  assert.deepEqual([blocDe(p, 'text')!.align, blocDe(p, 'text', 1)!.align], ['center', 'left'], 'sans réglage, un texte est centré');
  assert.deepEqual([blocDe(p, 'image')!.width, blocDe(p, 'image', 1)!.width, blocDe(p, 'image', 1)!.align], [25, 50, 'right'], 'des pixels, en part de la colonne');

  // La couleur qu'on voit : une rangée qui va d'un bord à l'autre de l'écran couvre celle de sa section.
  const teintes = (o: Omit<Element, 'type'>, rang?: string) => page([section({ backgroundColor: 'rgba(17, 17, 17, 1)', ...o }, { ...rangee([12, mots('Order')]), backgroundColor: rang })], 'sales').blocks.map((b) => b.type === 'section' && b.background)[0];
  assert.deepEqual([teintes({ contentWidth: 'fullPage' }, 'rgba(240, 240, 255, 1)'), teintes({ contentWidth: 'fullPage' }), teintes({ contentWidth: 'wide' }, 'rgba(240, 240, 255, 1)')], ['#f0f0ff', '#111111', '#111111']);
  assert.equal(teintes({ contentWidth: 'fullPage', padding: { paddingTop: 60 } }, 'rgba(240, 240, 255, 1)'), '#111111');
  assert.equal(teintes({ backgroundColor: undefined }, 'rgba(240, 240, 255, 1)'), '#f0f0ff');

  // Une icône à côté d'un texte, dans une colonne : empilée, elle reste du côté du texte, et reste petite.
  const q = page([section({}, rangee([6, rangee([2, image({ width: 40 })], [10, mots('One', { textAlign: 'left' })])], [6, mots('Two')]))], 'sales');
  assert.deepEqual(types(q.blocks), [['section', ['columns', ['image', 'text'], ['text']]]]);
  assert.deepEqual([blocDe(q, 'image')!.align, blocDe(q, 'image')!.width], ['left', 7]);

  // Ce qui n'est montré que sur un téléphone se laisse, sauf l'image qui remplit une colonne vide sur un ordinateur.
  const tel = { appearance: { desktop: false, mobile: true } };
  const r = page([section({}, rangee([6, mots('Text')], [6, image({ width: 300, ...tel })])), section(tel, mots('Again, for phones'))], 'sales');
  assert.deepEqual([types(r.blocks), codes(r)], [[['section', ['columns', ['text'], ['image']]]], ['page_mobile']]);
});

test('un gros texte est un titre, et une liste garde ses numéros et ses liens', () => {
  const p = page([
    mots('A long enough paragraph, the size of most texts on the page.'), mots('Big words', { fontSize: 40 }), mots('Bold by its font', { fontFamily: 'OutfitSemiBold33' }),
    { type: 'Headline', content: '<h2>See <a href="https://example.com/">this</a></h2>', fontSize: 30 },
    { type: 'BulletList', content: '<ol><li>One</li><li>Two</li></ol>' },
    { type: 'BulletList', content: '<ol><li>Three</li><li>Four</li></ol>', listStart: 3 },
    { type: 'BulletList', content: '<ul><li>With a <a href="https://example.com/a">link</a></li></ul>' },
  ], 'sales', { reglages: { textFontSize: 18 } });
  assert.deepEqual(types(p.blocks), ['text', 'heading', 'text', 'heading', 'bullets', 'text', 'text']);
  assert.deepEqual([blocDe(p, 'heading')!.level, blocDe(p, 'heading')!.size, blocDe(p, 'text')!.size], [3, 'lg', 'md']);
  assert.equal(blocDe(p, 'text', 1)!.md, '**Bold by its font**');
  assert.equal(blocDe(p, 'bullets')!.icon, 'number');
  const icones = ['fas fa-check', '', 'fas fa-times', 'fas fa-circle', 'fas fa-phone', 'far fa-check-circle'].map((listItemClassName) => blocDe(page([{ type: 'BulletList', content: '<ul><li>One</li></ul>', listItemClassName }], 'sales'), 'bullets')!.icon);
  assert.deepEqual(icones, ['check', 'check', 'cross', 'dot', 'dot', 'check'], 'un téléphone n\'est pas une coche');
  assert.match(markdownVersHtml(blocDe(p, 'text', 2)!.md), /<ol start="3">/);
  assert.equal(blocDe(p, 'text', 3)!.md, '- With a [link](https://example.com/a)');
  assert.deepEqual(codes(p), ['titre_lien']);
  const q = page([{ type: 'Headline', content: '<h2>By paying, you agree to our <a href="https://example.com/terms">terms</a></h2>', fontSize: 16, textAlign: 'center' }], 'sales');
  assert.deepEqual([types(q.blocks), blocDe(q, 'text')!.md, blocDe(q, 'text')!.align, codes(q)], [['text'], 'By paying, you agree to our [terms](https://example.com/terms)', 'center', []], 'un petit titre garde son lien');
});

test('chaque pièce plus rare devient la nôtre la plus proche, ou se signale', () => {
  const fichiers = { 7: { id: 7, path: 'https://files.example.com/guide.pdf' }, 8: { id: 8, path: 'https://img.example.com/back.jpg' } };
  const p = page([
    { type: 'Badge', text: 'New <3' },
    { type: 'Menu', menuItems: [{ text: 'Shop', link: 'https://example.com/shop', subMenuItems: [{ text: 'Books', link: 'https://example.com/books' }] }] },
    { type: 'Button', text: 'Get the PDF', action: 'downloadFile', fileId: 7, background: 'linear-gradient(90deg, rgb(200, 0, 0) 0%, rgb(0, 0, 200) 100%)' },
    { type: 'Countdown', countdownType: 'fixed', fixed: { date: '2030-01-02T03:04:05+00:00' } },
    { type: 'Countdown', countdownType: 'delay', delay: { days: 1, hours: 2 } },
    { type: 'Carousel', enfants: [{ type: 'CarouselItem', enfants: [mots('Slide 1')] }, { type: 'CarouselItem', enfants: [mots('Slide 2')] }] },
    { type: 'Row', backgroundFileId: 8, padding: { paddingTop: 200, paddingBottom: '200px' }, enfants: [{ type: 'Column', size: 12 }] },
    { type: 'Section', backgroundFileId: 8, padding: { paddingBottom: 40 }, enfants: [{ type: 'Row', padding: { paddingBottom: 40 }, enfants: [{ type: 'Column', size: 12 }] }] },
    { type: 'Section', backgroundFileId: 8, enfants: [mots('On a picture')] },
    { ...mots('Later'), delay: 30 }, { type: 'Recaptcha' }, { type: 'OptInRecaptcha' },
    { type: 'RawHtml', html: '<table><tr><th>Plan</th><th>Price</th></tr><tr><td>Free</td><td>$0 | month</td></tr></table>' },
  ], 'sales', { fichiers });
  assert.deepEqual(types(p.blocks), ['text', 'text', 'button', 'countdown', 'countdown', 'text', 'text', 'image', ['section', 'text'], 'text', 'text']);
  assert.equal(blocDe(p, 'text', 1)!.md, '[Shop](https://example.com/shop)\u00a0· [Books](https://example.com/books)');
  assert.deepEqual([blocDe(p, 'button')!.url, p.style.accent], ['https://files.example.com/guide.pdf', '#c80000'], 'la première couleur d\'un dégradé');
  assert.deepEqual([blocDe(p, 'countdown')!.mode, blocDe(p, 'countdown')!.until], ['fixed', '2030-01-02T03:04:05.000Z']);
  assert.deepEqual([blocDe(p, 'countdown', 1)!.mode, blocDe(p, 'countdown', 1)!.minutes], ['visitor', 1560]);
  assert.equal(blocDe(p, 'image')!.url, 'https://img.example.com/back.jpg', 'une boîte vide avec une image de fond est une image, une frise non');
  const html = markdownVersHtml(blocDe(p, 'text', 6)!.md);
  assert.ok(/<th[^>]*>Plan<\/th>/.test(html) && /<td[^>]*>\$0 \| month<\/td>/.test(html), html);
  assert.deepEqual(codes(p).sort(), ['bouton_fichier', 'carrousel', 'code', 'element_delai', 'fond_image']);
  assert.equal(p.notes.find((n) => n.c === 'fond_image')!.n, 2);

  // Celui qui recommence chaque jour finit à une heure : dix-huit heures n'est pas dix-huit heures à attendre.
  const chaqueJour = page([{ type: 'Countdown', countdownType: 'daily', daily: { hours: 18, minutes: 30 }, delay: { days: 3 } }, { type: 'Countdown', countdownType: 'deadline' }]);
  assert.deepEqual([blocDe(chaqueJour, 'countdown')!.minutes, blocDe(chaqueJour, 'countdown', 1)!.minutes, chaqueJour.notes.map((n) => [n.c, n.n])], [1440, 1440, [['rebours', 2]]]);

  // Une galerie range ses images dans des rangées, dans des colonnes : elles restent côte à côte.
  const photo = (size: number): Element => ({ type: 'Column', size, enfants: [{ type: 'Row', backgroundFileId: 8, padding: { paddingTop: 75, paddingBottom: 75 }, enfants: [{ type: 'Column', size: 12 }] }] });
  const galerie = (...fin: Element[]): Element => ({ type: 'Row', enfants: [{ type: 'Column', size: 7, enfants: [{ type: 'Row', enfants: [photo(4), photo(4), photo(4)] }] }, { type: 'Column', size: 5, enfants: [{ type: 'Row', enfants: [photo(6), photo(6)] }, ...fin] }] });
  const g = page([galerie()], 'sales', { fichiers });
  assert.deepEqual(types(g.blocks), [['columns', ['image'], ['image'], ['image']], ['columns', ['image'], ['image']]]);
  assert.deepEqual([...tousLesBlocs(g.blocks)].flatMap((b) => (b.type === 'image' ? [b.width] : [])), [100, 100, 100, 100, 100]);
  assert.deepEqual(types(page([galerie(mots('Our garden'))], 'sales', { fichiers }).blocks), [['columns', ['image', 'image', 'image'], ['image', 'image', 'text']]], 'avec un texte, chaque colonne garde ses images');

  // Une fenêtre qu'ouvre un lien dans un texte : ses mots ne sont plus nulle part, et c'est dit.
  const etat = etatDeLaPage(pagePublique([mots('Read <span popupid="fen">the terms</span>')]))!;
  Object.assign((etat.page as { entities: Record<string, unknown> }).entities, { fen: { id: 'fen', type: 'Popup', title: 'Terms', childIds: ['t'] }, t: { id: 't', type: 'Text', content: 'Our terms', parentId: 'fen' } });
  assert.deepEqual(codes(traduirePage(etat, { genre: 'sales', champs: new Map(), personnel: (t) => t })), ['fenetre_perdue']);
});

test('un code collé garde ses textes et ses vidéos à leur place, et dit ce qu\'un autre site montrait là', () => {
  const colle = (html: string) => { const p = page([{ type: 'RawHtml', html, textAlign: 'center' }], 'sales'); return [types(p.blocks), p.notes.map((n) => n.v ?? n.c)]; };
  const video = '<iframe width="560" src="https://www.youtube.com/embed/aqz-KE-bpKQ"></iframe>', agenda = 'https://calendar.example.com/ana?x=1&amp;y=2';
  assert.deepEqual(colle(`<h3>Before</h3>${video}<p>After</p>`), [['text', 'video', 'text'], ['code']]);
  assert.deepEqual(colle(`<style>.v{padding:0}</style><div class="v">${video}</div>`), [['video'], []], 'le cadre d\'une vidéo n\'est rien de plus');
  for (const src of [`"${agenda}"`, `'${agenda}'`, agenda, `"${agenda.replace('https:', '')}"`]) assert.deepEqual(colle(`<div><iframe src=${src}></iframe></div>`), [[], ['https://calendar.example.com/ana?x=1&y=2']]);
  assert.deepEqual(colle(`<p>Book a call</p><iframe src="${agenda}"></iframe>`), [['text'], ['code', 'https://calendar.example.com/ana?x=1&y=2']]);
  assert.deepEqual(colle(`<p>Loading</p><script>x()</script>${video}`), [['video'], ['code']], 'les mots d\'un script ne disent rien à personne');
  assert.deepEqual(colle('<div id="widget"></div>'), [[], ['code']]);
});

test('une icône, un son et un sondage laissent ce qu\'ils ont d\'utile', () => {
  const icone = (o: Omit<Element, 'type'>): Element => ({ type: 'Icon', iconClassName: 'fab fa-instagram', alignSelf: 'center', ...o });
  const lien = page([icone({ action: 'OpenUrl', link: 'https://www.example.com/ana_lopez/?x=1' }), icone({ action: 'OpenUrl', link: 'mailto:ana@example.com' })], 'sales');
  assert.deepEqual(lien.blocks.map((b) => b.type === 'text' && markdownVersHtml(b.md).replace(/<[^>]*>/g, '').trim()), ['example.com/ana_lopez', 'ana@example.com']);
  assert.deepEqual(lien.blocks.map((b) => b.type === 'text' && [b.align, /href="([^"]*)"/.exec(markdownVersHtml(b.md))?.[1]]), [['center', 'https://www.example.com/ana_lopez/?x=1'], ['center', 'mailto:ana@example.com']]);
  assert.deepEqual(lien.notes, [{ c: 'icone_lien', n: 2 }]);
  // Un lien débranché, ou qui descend dans la page : l'icône ne fait plus que décorer.
  const decor = page([icone({ action: 'None', link: 'https://example.com/old' }), icone({}), icone({ action: 'OpenUrl', link: '#bas' }), mots('Down here', { htmlAttrId: 'bas' })], 'sales');
  assert.deepEqual([types(decor.blocks), decor.notes], [['text'], [{ c: 'element', v: 'icon', n: 3 }]]);
  const photo = (action?: string): Element => ({ type: 'Image', url: 'https://example.com/a.png', link: 'https://example.com/old', ...(action && { action }) });
  assert.deepEqual([photo(), photo('OpenUrl'), photo('None'), photo('ShowPopup')].map((x) => blocDe(page([x], 'sales'), 'image')!.link), ['https://example.com/old', 'https://example.com/old', '', '']);

  const sons = page([{ type: 'Audio', fileId: 7, url: 'https://example.com/old.mp3' }, { type: 'Audio', url: 'https://example.com/b.mp3' }, { type: 'Audio' }], 'sales', { fichiers: { 7: { id: 7, path: 'https://files.example.com/a.mp3' } } });
  assert.deepEqual([sons.blocks, sons.notes], [[], [{ c: 'audio', v: 'https://files.example.com/a.mp3' }, { c: 'audio', v: 'https://example.com/b.mp3' }, { c: 'audio' }]]);

  // Ce qui suivait les questions : ce que contient le sondage, une page, ou une fenêtre.
  const questions = ['Beginner?', '<b>Camera?</b>'].map((title) => ({ title, answers: [{ title: 'Yes' }] }));
  const sondage = (o: Omit<Element, 'type'>): Element => ({ type: 'Survey', questions, enfants: [mots('The result')], ...o });
  const [fin, ailleurs] = [{}, { redirectUrl: 'https://example.com/result' }].map((o) => page([sondage(o)], 'sales'));
  assert.deepEqual([blocDe(fin, 'text')!.md, fin.notes.map((n) => [n.c, n.v])], ['The result', [['sondage', 'Beginner?'], ['sondage', 'Camera?']]]);
  assert.deepEqual([types(ailleurs.blocks), blocDe(ailleurs, 'button')!.url], [['button'], 'https://example.com/result']);
  const etat = etatDeLaPage(pagePublique([sondage({ popupId: 'fen' }), icone({ action: 'ShowPopup', popupId: 'fen' }), mots('The end')]))!;
  Object.assign((etat.page as { entities: Record<string, unknown> }).entities, { fen: { id: 'fen', type: 'Popup', title: 'Result', childIds: ['t'] }, t: { id: 't', type: 'Text', content: 'Your score', parentId: 'fen' } });
  assert.deepEqual(traduirePage(etat, { genre: 'sales', champs: new Map(), personnel: (t) => t }).blocks.map((b) => b.type === 'text' && b.md), ['Your score', 'The end']);
});

test('ce qui se voit seul dans sa colonne reste, ou se signale', () => {
  const p = page([
    { type: 'Row', enfants: [{ type: 'Column', size: 6, enfants: [{ type: 'Countdown', countdownType: 'delay', delay: { days: 1 } }] }, { type: 'Column', size: 6, enfants: [mots('Doors close soon')] }] },
    section({}, { type: 'BookingCalendar', enfants: [{ type: 'BookingCalendarForm', enfants: [mots('Pick a time')] }] }),
    section({}, { type: 'ContactUsForm', enfants: [mots('Write to us')] }),
    section({}, { type: 'ContentBox', header: { title: 'What you get' } }), section({}, { type: 'ContentBox', header: { title: 'Hidden', visibility: false } }),
    { type: 'Faq', enfants: [{ type: 'FaqItem', title: 'Can I come?' }] },
  ], 'sales');
  assert.deepEqual(types(p.blocks), [['columns', ['countdown'], ['text']], ['section', 'text'], ['section', 'text'], ['section', 'heading'], 'faq']);
  assert.deepEqual(p.notes.map((n) => [n.c, n.v]), [['element', 'booking calendar'], ['element', 'contact us form']], 'le calendrier et le formulaire de contact se perdent, leurs mots restent');
});

test('un élément fait il y a longtemps se lit comme ceux d\'aujourd\'hui', () => {
  const p = page([
    { type: 'FORM_INPUT', options: { slug: 'email', placeholder: 'Your email' }, styles: {} }, { type: 'FORM_INPUT', options: { slug: 'first_name', placeholder: 'Your name', optional: true }, styles: {} },
    { type: 'BUTTON', options: { text: 'Send it', action: 'sendForm', redirectionType: 'nextStep' }, styles: { background: 'rgba(200, 30, 30, 1)', fontSize: '20px' } },
  ]);
  const f = blocDe(p, 'optin')!;
  assert.deepEqual([types(p.blocks), f.button, f.fields.map((x) => [x.name, x.label, x.required])], [['optin'], 'Send it', [['email', 'Your email', true], ['first_name', 'Your name', false]]]);
  assert.deepEqual([p.style.accent, codes(p)], ['#c81e1e', []]);
});

test('un formulaire d\'un seul tenant garde ses questions, ses cases, son bouton et ce qu\'il dit une fois envoyé', () => {
  const formulaire = (action: Record<string, unknown>, ...plus: Record<string, unknown>[]): Element => ({
    type: 'OptInForm', layout: 'one_column', action, buttonCommonStyles: { background: 'rgba(200, 30, 30, 1)' },
    subEntities: [
      { type: 'field', slug: 'first_name', label: 'Your first name', placeholder: 'Ann', optional: true }, { type: 'field', slug: 'email', placeholder: 'Your email' }, { type: 'field', slug: 'camera', placeholder: 'Your camera' },
      ...plus, { type: 'checkbox', content: '<p>Send me the <a href="https://example.com/news">news</a></p>' }, { type: 'recaptcha', slug: 'recaptcha' }, { type: 'submit_button', text: 'Get the guide', subText: 'Free' },
    ],
  });
  const p = page([{ type: 'Field', slug: 'phone_number', placeholder: 'Phone' }, formulaire({ redirectionType: 'none', successOptInScreen: { headingText: 'All set!', text: 'Check your inbox.' } }), { type: 'Button', text: 'Call me', action: 'sendForm' }]);
  const [f, g] = p.blocks.filter((b) => b.type === 'optin');
  assert.deepEqual([types(p.blocks), f.button, f.note, f.fields.map((x) => [x.name, x.label, x.required])],
    [['optin', 'text', 'optin'], 'Get the guide', 'Free Send me the news', [['first_name', 'Your first name', false], ['email', 'Your email', true], ['custom:camera', 'Your camera', true]]]);
  assert.deepEqual([g.button, g.fields.map((x) => x.name)], ['Call me', ['phone', 'email']], 'une question posée sur la page reste à l\'autre formulaire');
  assert.deepEqual([p.reglages.after_optin, p.reglages.message, p.style.accent, codes(p)], ['message', 'All set!\nCheck your inbox.', '#c81e1e', ['case_a_cocher']]);
  const q = page([formulaire({ redirectionType: 'customUrl', urlRedirect: 'https://example.com/next' }, { type: 'dropdown', label: 'Your level', optionsConfig: { source: 'pageOnly', pageOnly: { options: [{ id: '1', label: 'New' }] } } })]);
  assert.deepEqual([q.reglages.after_optin, q.reglages.redirect_url, q.notes.map((n) => [n.c, n.v])], ['url', 'https://example.com/next', [['champ_formulaire', 'Your level'], ['case_a_cocher', undefined]]]);
  // Le bouton d'avant porte lui-même ses mots de fin.
  assert.equal(page([{ type: 'Field', slug: 'email' }, { type: 'Button', action: 'sendForm', redirectionType: 'none', optInSuccessText: 'See you soon' }]).reglages.message, 'See you soon');
});

test('une page ne dit que ce que disait l\'originale, et une page dans une autre langue se signale', () => {
  const noeuds: Element[] = [{ type: 'Text', html: '<p>Bienvenue</p>', content: '' }, { type: 'Field', slug: 'email', placeholder: 'Votre e-mail' }, { type: 'Button', text: 'Envoyer', action: 'sendForm' }];
  const p = page(noeuds, 'optin', { langue: 'fr' });
  assert.deepEqual([types(p.blocks), blocDe(p, 'text')!.md, blocDe(p, 'optin')!.note, codes(p)], [['text', 'optin'], 'Bienvenue', '', ['page_langue']]);
  assert.deepEqual([codes(page(noeuds)), codes(page([noeuds[0]], 'sales', { langue: 'fr' }))], [[], []], 'en anglais, ou sans rien de nos mots, il n\'y a rien à dire');
  // Des mots au-dessus de chaque champ, ou seuls avec lui dans une colonne, sont son nom.
  const champ = (slug: string, o: Omit<Element, 'type'> = {}): Element => ({ type: 'Field', slug, placeholder: 'x', ...o }), envoi: Element = { type: 'Button', text: 'Send', action: 'sendForm' };
  const libelles = (...n: Element[]) => { const f = page(n); return [types(f.blocks), blocDe(f, 'optin')!.fields.map((c) => c.label)]; };
  assert.deepEqual(libelles(mots('Your <b>name</b>:'), champ('first_name'), mots('Your email'), champ('email'), envoi), [['optin'], ['Your name', 'Your email']]);
  assert.deepEqual(libelles({ type: 'Row', enfants: [{ type: 'Column', size: 6, enfants: [mots('Your name'), champ('first_name')] }, { type: 'Column', size: 6, enfants: [mots('Your email'), champ('email')] }] }, envoi), [['optin'], ['Your name', 'Your email']]);
  assert.deepEqual(libelles(mots('Two questions'), champ('first_name'), champ('email'), envoi), [['text', 'optin'], ['x', 'x']]);
  assert.deepEqual(libelles(mots('Big', { fontSize: 30 }), champ('first_name', { label: 'Name' }), mots('Your email'), champ('email'), envoi), [['heading', 'text', 'optin'], ['Name', 'x']]);
  // Un texte vide garde souvent un reste de code : une colonne qui n'a que lui est vide.
  const vide = page([{ type: 'Row', enfants: [{ type: 'Column', size: 6, enfants: [{ type: 'Text', content: '<p><br></p>', html: '<p dir="ltr"><br></p>' }] }, { type: 'Column', size: 6, enfants: [mots('Alone')] }] }], 'sales');
  assert.deepEqual(types(vide.blocks), types(page([{ type: 'Row', enfants: [{ type: 'Column', size: 6, enfants: [] }, { type: 'Column', size: 6, enfants: [mots('Alone')] }] }], 'sales').blocks));
});

test('un bouton, un menu ou un lien qui descend dans la page y descend encore', () => {
  const vers = (cible: string, text = cible, o: Omit<Element, 'type'> = {}): Element => ({ type: 'Button', text, action: 'openUrl', linkUrl: cible, ...o });
  const formulaire: Element[] = [{ type: 'Field', slug: 'email', placeholder: 'Your email' }, { type: 'Button', text: 'Send', action: 'sendForm' }];
  const noeuds: Element[] = [
    section({}, { type: 'Menu', menuItems: [{ text: 'Prices', link: '#section-prix' }, { text: 'Gone', link: '#section-gone' }, { text: 'Join', link: 'https://photo.example.com/home/#form-1' }] },
      vers('#form-1'), vers('https://photo.example.com/home?x=1#titre'), vers('#section-prix'), vers('#code'), mots('See <a href="#section-prix">the prices</a> or <a href="#section-gone">the rest</a>.')),
    section({ htmlAttrId: 'section-prix' }, mots('Ten dollars.'), { type: 'Headline', content: '<h2>All of it</h2>', htmlAttrId: 'titre' }),
    section({}, mots('Before'), { type: 'RawHtml', html: '<script>x()</script>', htmlAttrId: 'code' }),
    section({ htmlAttrId: 'form-1' }, ...formulaire),
  ];
  const lire = (n: Element[], genre: ContextePage['genre'] = 'sales') => traduirePage(etatDeLaPage(pagePublique(n))!, { genre, champs: new Map(), personnel: (t) => t, adresse: 'https://photo.example.com/home' });
  const p = lire(noeuds), [, prix, code, form] = p.blocks, titre = blocDe(p, 'heading')!;
  assert.ok(prix.type === 'section' && code.type === 'section' && form.type === 'section');
  assert.equal(blocDe(p, 'text')!.md, `[Prices](#b-${prix.id})\u00a0· [Join](#b-${form.id})`);
  assert.deepEqual([...tousLesBlocs(p.blocks)].flatMap((b) => (b.type === 'button' ? [[b.action, b.block]] : [])), [['block', form.id], ['block', titre.id], ['block', prix.id], ['block', code.id]], 'ce qui n\'est pas repris mène à ce qui l\'entourait');
  assert.equal(blocDe(p, 'text', 1)!.md, `See [the prices](#b-${prix.id}) or the rest.`);
  assert.match(markdownVersHtml(blocDe(p, 'text', 1)!.md), new RegExp(`<a href="#b-${prix.id}"[^>]*>the prices</a>`));
  assert.deepEqual(p.notes.map((n) => [n.c, n.v, n.n]), [['lien_perdu', '#section-gone', 2], ['code', undefined, undefined]]);
  assert.deepEqual(lirePage({ blocks: p.blocks, style: p.style }).problemes, []);
  // Sans lien valable, un bouton mène au formulaire de la page ; sans formulaire, à l'étape suivante. Les deux se disent.
  for (const sansLien of [vers('#', 'Join'), vers('', 'Join'), vers('#section-gone', 'Join'), { type: 'Button', text: 'Join', action: 'showPopup', popup: 'gone' }]) {
    const q = lire([sansLien, ...formulaire], 'optin'), b = blocDe(q, 'button')!;
    assert.deepEqual([b.action, b.block, codes(q)], ['block', blocDe(q, 'optin')!.id, ['bouton_lien']]);
    const r = lire([sansLien]);
    assert.deepEqual([blocDe(r, 'button')!.action, 'block' in blocDe(r, 'button')!, codes(r)], ['next', false, ['bouton_lien']]);
  }
});

test('ce qui suit un formulaire reste ce que voulait l\'original', () => {
  const suite = (o: Omit<Element, 'type'>, regle?: boolean) => { const { after_optin: ou, redirect_url: url, double_optin: deux } = page([{ type: 'Field', slug: 'email' }, { type: 'Button', text: 'Send', action: 'sendForm', ...o }], 'optin', { deux: regle }).reglages; return [ou, url, deux]; };
  assert.deepEqual(suite({ redirectionType: 'nextStep' }), ['next', undefined, undefined]);
  assert.deepEqual(suite({ redirectionType: 'customUrl', urlRedirect: 'https://example.com/a' }), ['url', 'https://example.com/a', undefined]);
  assert.deepEqual(suite({ redirectionType: 'customUrl', urlRedirect: '' }), ['message', undefined, undefined], 'sans adresse, le visiteur reste sur la page');
  assert.deepEqual(suite({ redirectionType: 'nextStep' }, true), ['next', undefined, true]);
  assert.deepEqual(suite({ redirectionType: 'none' }, true), ['message', undefined, true], 'leur double inscription vaut pour toute la page');
  assert.equal(page([mots('Hello')], 'page', { deux: true }).reglages.double_optin, undefined, 'sans formulaire, rien à confirmer');
});

test('une page garde sa place dans les moteurs de recherche', () => {
  const vue = (genre: ContextePage['genre'], o: Parameters<typeof pagePublique>[1] = {}) => page([mots('Hello')], genre, o).reglages.indexable;
  assert.deepEqual((['optin', 'sales', 'checkout', 'page'] as const).map((g) => vue(g)), [true, true, true, true], 'une page se montre tant qu\'on ne l\'a pas cachée');
  assert.deepEqual((['upsell', 'downsell', 'thankyou'] as const).map((g) => vue(g)), [false, false, false], 'sauf ce qui suit un achat ou une inscription');
  assert.deepEqual([{ index: false }, { index: true }, { index: null }, { index: 'maybe' }].map((seo) => vue('sales', { seo })), [false, true, true, false]);
  assert.deepEqual(['popup', 'inline'].map((type) => vue('optin', { type })), [false, false], 'le formulaire d\'un autre site n\'avait pas de page');
  assert.equal(page([mots('Hello')], 'sales', { seo: { title: '%TITRE%' } }).reglages.seo_title, '', 'le titre qu\'un modèle laisse à remplir n\'en est pas un');
});

test('un code de suivi et une image de partage se signalent', () => {
  const code = (o: Parameters<typeof pagePublique>[1]) => codeAjoute(pagePublique([mots('Hello')], o));
  assert.deepEqual([{}, { tete: '<style>p{color:red}</style>' }, { tete: '<script>window.onload = function () {\n  window.parent.postMessage({}, "*");\n}</script>' }].map(code), [false, false, false]);
  assert.deepEqual([{ tete: '<script>track()</script>' }, { pied: '<script async src="https://example.org/tag.js"></script>' }, { tete: '<script data-cookieconsent="marketing">track()</script>' }].map(code), [true, true, true]);
  assert.equal(codeAjoute(pagePublique([]).replace('<div id="app">', '<div id="app"><script>x()</script>')), false, 'un code posé au milieu de la page est déjà un de ses éléments');
  assert.equal(codeAjoute('not a page'), false);
  assert.deepEqual([page([mots('Hello')], 'sales', { seo: { socialImage: 52 } }), page([mots('Hello')], 'sales')].map(codes), [['image_partage'], []]);
});

test('ce qui est écrit autour d\'une liste reste, dans l\'ordre', () => {
  const liste = (content: string) => page([{ type: 'BulletList', content }], 'sales').blocks.map((b) => (b.type === 'bullets' ? b.items : b.type === 'text' && b.md));
  assert.deepEqual(liste('<p><b>Inside:</b></p><ul><li>One</li><li>Two</li></ul><p>Worth $200</p>'), ['**Inside:**', ['One', 'Two'], 'Worth $200']);
  assert.deepEqual(liste('<ul><li>One</li></ul><p>&nbsp;</p><ul><li>Two</li></ul>'), [['One', 'Two']], 'deux listes que rien ne sépare n\'en font qu\'une');
  assert.deepEqual(liste('<div>Only words</div>'), ['Only words']);
  assert.deepEqual(liste('<ul><li>One<ul><li>Deeper</li></ul></li></ul><p>After</p>').at(-1), 'After');
});

test('un bon de commande en deux temps garde sa place et ses mots', () => {
  const p = page([
    mots('Before'),
    { type: 'TwoStepPaymentForm', enfants: [
      { type: 'TwoStepPaymentFormStep', headline: 'Step 1', buttonText: 'Next', enfants: [{ type: 'Field', slug: 'email' }, mots('Free shipping')] },
      { type: 'TwoStepPaymentFormStep', headline: 'Step 2', buttonText: 'Order now', buttonSubText: 'No hidden fees', footerText: 'Secure payment', enfants: [{ type: 'PaymentMethod' }, { type: 'WaiverCheckbox', content: '<p>I waive my right</p>' }, { type: 'PaymentButton', text: 'Second button' }] },
    ] },
    mots('After'),
  ], 'checkout');
  assert.deepEqual(types(p.blocks), ['text', 'text', 'checkout', 'text', 'text']);
  assert.deepEqual([blocDe(p, 'text', 1)!.md, blocDe(p, 'text', 3)!.md], ['Free shipping', 'After']);
  assert.match(blocDe(p, 'text', 2)!.md, /I waive my right/);
  assert.deepEqual(codes(p), ['case_a_cocher']);
  const seul = page([{ type: 'PaymentButton', text: 'Pay', subText: '30 days to *change* your mind' }], 'checkout');
  assert.deepEqual([types(seul.blocks), blocDe(seul, 'text')!.md], [['checkout', 'text'], '30 days to \\*change\\* your mind']);
});

test('l\'option d\'un bon de commande garde ses mots et son image', () => {
  const option = (...enfants: Element[]): Element => ({ type: 'OrderBump', title: 'Yes, add it', enfants });
  const p = page([
    option(rangee([4, { type: 'Image', externalUrl: 'https://img.example.com/pack.png' }], [8, mots('It\'s <b>half price</b>.<br>Today.'), { type: 'BulletList', content: '<ul><li>One</li><li>Two</li></ul>' }])),
    option(mots('A second one')), { type: 'PaymentButton', text: 'Pay' },
  ], 'checkout', { offre: { id: 1, pricePlans: [{ id: 31 }] }, option: { id: 64, pricePlans: [{ id: 43 }] } });
  assert.deepEqual(p.option, { offre: '64', titre: 'Yes, add it', texte: 'It\'s half price.\nToday.\n• One\n• Two', image: 'https://img.example.com/pack.png' });
  assert.deepEqual([types(p.blocks), codes(p), p.prix, [...p.prixOptions]], [['checkout'], [], ['31'], [['64', '43']]], 'elle ne reste pas en double dans la page');
  const longue = page([option(mots('word '.repeat(200)), { type: 'Video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })], 'checkout');
  assert.equal(longue.option!.texte.length <= 600 && longue.option!.texte.length > 550, true);
  assert.deepEqual(codes(longue).sort(), ['element', 'texte_coupe']);
  assert.equal(page([option(mots('Nowhere to sell it'))], 'sales').option, null);
});

test('un tableau de valeurs reste un tableau, sauf dans un e-mail', () => {
  const t = '<table><caption>Plans</caption><thead><tr><th>Plan</th><th colspan="2">Price</th></tr></thead><tbody><tr><td>Free</td><td>$0</td><td></td></tr><tr><td><b>Pro</b></td><td>$9</td><td>month</td></tr></tbody></table>';
  assert.equal(htmlVersMarkdown(t, { tableaux: true }), 'Plans\n\n| Plan | Price |  |\n| --- | --- | --- |\n| Free | $0 |  |\n| **Pro** | $9 | month |');
  assert.ok(!htmlVersMarkdown(t).includes('|'));
  for (const mise of [`<table><tr><td>${'word '.repeat(80)}</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>`, '<table><tr><td><table><tr><td>a</td><td>b</td></tr></table></td><td>c</td></tr><tr><td>d</td><td>e</td></tr></table>', '<table><tr><td>one</td></tr><tr><td>two</td></tr></table>']) {
    assert.ok(!htmlVersMarkdown(mise, { tableaux: true }).includes('|'), mise.slice(0, 40));
  }
});

test('un bouton garde sa couleur tant qu\'il se voit sur son fond', () => {
  assert.deepEqual([['#ffd700', '#ffffff'], ['#00ecff', '#f8f8f8'], ['#111111', '#ffffff']].map(([a, f]) => seConfond(a, f)), [false, false, false]);
  assert.deepEqual([['#111111', '#0a0a0a'], ['#111111', '#333333'], ['#ffffff', '#f8f8f8'], ['#111111', '#00205b']].map(([a, f]) => seConfond(a, f)), [true, true, true, true]);
});

test('rien d\'exécutable ne traverse, et tout passe par la validation des pages', () => {
  const p = page([
    { type: 'Text', content: '<p onclick="x()">Hello<script>alert(1)</script><img src=x onerror=alert(1)> <a href="javascript:alert(1)">click</a> &lt;img src=x onerror=alert(2)&gt; [a](javascript:alert(3))</p>' },
    { type: 'Headline', content: '<h1><svg onload=alert(1)></svg>Title</h1>' },
    { type: 'Button', text: 'Go', action: 'openUrl', linkUrl: 'javascript:alert(1)' },
    { type: 'Image', url: 'data:image/svg+xml;base64,AAAA' },
    { type: 'Video', url: 'https://evil.example.com/x.html' },
    { type: 'RawHtml', html: '<script src="https://evil.example.com/x.js"></script>' },
    { type: 'Menu', menuItems: [{ text: 'a](javascript:alert(1))', link: 'javascript:alert(1)' }, { text: 'Home', link: 'https://example.com/' }] },
  ], 'sales');
  const brut = JSON.stringify(p.blocks);
  assert.ok(!/<script|onerror=alert\(1\)|data:image|evil/.test(brut), brut);
  for (const b of tousLesBlocs(p.blocks)) {
    if (b.type !== 'text') continue;
    const html = markdownVersHtml(b.md);
    assert.ok(!/<(script|img|svg|iframe)/i.test(html) && !/href="(?!https:)/i.test(html), html);
  }
  const b = [...tousLesBlocs(p.blocks)].find((x) => x.type === 'button')!;
  assert.ok(b.type === 'button' && b.action === 'next' && b.url === '');
  assert.deepEqual(lirePage({ blocks: p.blocks, style: p.style }).problemes, []);
  assert.ok(codes(p).includes('code') && codes(p).includes('bouton_lien') && codes(p).includes('video_absente'));
});

test('ce que dit une case à cocher reste sous le bouton, avec ses liens', () => {
  const champ: Element = { type: 'Field', slug: 'email' }, envoyer: Element = { type: 'Button', action: 'sendForm', text: 'Send' };
  const accord: Element = { type: 'Checkbox', content: '<p>I accept the <a href="https://example.com/terms">terms</a> &amp; the <a href="https://example.com/privacy">privacy policy</a></p>' };
  const texte = 'I accept the terms & the privacy policy', liens = '[terms](https://example.com/terms)\u00a0· [privacy policy](https://example.com/privacy)';
  // Un bon de commande n'a pas de mention à lui : le texte le suit.
  const vente = page([champ, accord, { type: 'PaymentButton', text: 'Pay' }], 'checkout');
  assert.deepEqual([types(vente.blocks), codes(vente)], [['checkout', 'text'], ['case_a_cocher']]);
  assert.deepEqual([blocDe(vente, 'text')!.md, blocDe(vente, 'text')!.size, blocDe(vente, 'text')!.muted], ['I accept the [terms](https://example.com/terms) & the [privacy policy](https://example.com/privacy)', 'sm', true]);
  // Un formulaire garde la mention avec l'inscription, avant ou après son bouton ; elle ne porte pas de lien, qui la suit.
  for (const ordre of [[champ, accord, envoyer], [champ, envoyer, accord]]) {
    const p = page(ordre);
    assert.deepEqual([types(p.blocks), blocDe(p, 'optin')!.note, blocDe(p, 'text')!.md], [['optin', 'text'], texte, liens]);
  }
  const seul = page([accord], 'sales');
  assert.deepEqual(types(seul.blocks), ['text'], 'sans formulaire, le texte reste');
});

test('ce qui est coupé ou n\'a pas d\'adresse se dit', () => {
  const p = page([
    mots('See <a href="#prices">prices</a>, <a href="/terms">terms</a> and <a href="#">this</a>'), { type: 'Menu', menuItems: [{ text: 'Prices', link: '#prices' }, { text: 'Shop', link: 'https://example.com/shop' }] },
    { type: 'Button', text: 'x'.repeat(130), action: 'openUrl', linkUrl: 'https://example.com/' }, { type: 'LanguageSwitcher' }, { type: 'Video', fileId: 99 },
    { type: 'Faq', enfants: [{ type: 'FaqItem', title: 'Why?', enfants: [mots('Because.'), { type: 'Countdown', countdownType: 'delay', delay: { days: 1 } }] }] },
  ], 'sales');
  assert.deepEqual(p.notes.map((n) => [n.c, n.v?.slice(0, 40), n.n]), [
    ['lien_perdu', '#prices', 2], ['lien_perdu', '/terms', undefined], ['texte_coupe', 'x'.repeat(40), undefined], ['element', 'language switcher', undefined], ['video_absente', undefined, undefined], ['element', 'countdown in an answer', undefined],
  ]);
  const relatifs = [mots('See <a href="/terms">terms</a>, <a href="bio?x=1">bio</a>, <a href="example.com/x">x</a> and <a href="0612345678">call</a>'), { type: 'Button', text: 'Go', action: 'openUrl', linkUrl: '/shop' }];
  const q = traduirePage(etatDeLaPage(pagePublique(relatifs))!, { genre: 'sales', champs: new Map(), personnel: (t) => t, adresse: 'https://photo.example.com/school/home' });
  assert.deepEqual([blocDe(q, 'text')!.md, blocDe(q, 'button')!.url], ['See [terms](https://photo.example.com/terms), [bio](https://photo.example.com/school/bio?x=1), x and call', 'https://photo.example.com/shop'], 'un lien sans nom de site part de celui de la page');
  assert.deepEqual(q.notes.map((n) => [n.c, n.v]), [['lien_perdu', 'example.com/x'], ['lien_perdu', '0612345678']]);
  const vente = (genre: ContextePage['genre'], n: number) => {
    const carnet = new Carnet(), prix = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, plan: `${i}`, devise: 'usd' }));
    return [ceQueVend(genre, { produit: '1', prix: [], options: [] }, () => prix, () => 'Pack', carnet)?.main.length, carnet.notes().map((x) => x.c)];
  };
  assert.deepEqual([vente('checkout', 10), vente('checkout', 11), vente('upsell', 1), vente('upsell', 2)], [[10, []], [10, ['commande_trop']], [1, []], [1, ['commande_trop']]]);
  // Les prix d'une page qui n'a rien dit se proposent, et le disent. Un prix qu'elle montrait et qui n'est pas là ne se remplace pas.
  const deux = [{ id: 'a', plan: '1', devise: 'usd' }, { id: 'b', plan: '2', devise: 'usd' }];
  const vendu = (produit: string, prix: string[], option: string | null) => {
    const carnet = new Carnet(), v = ceQueVend('checkout', { produit, prix, options: [{ produit: 'd2', prix: option }] }, (p) => (p === 'd2' ? [{ id: 'c', plan: '3', devise: 'usd' }, { id: 'd', plan: '4', devise: 'usd' }] : deux), () => 'Pack', carnet);
    return [v?.main, v?.bumps.map((b) => b.price_id), carnet.notes().map((x) => x.c)];
  };
  assert.deepEqual(vendu('d1', ['2'], '4'), [['b'], ['d'], []]);
  assert.deepEqual(vendu('d1', [], '4'), [['a', 'b'], ['d'], ['commande_devinee']]);
  assert.deepEqual(vendu('p1', [], null), [['a', 'b'], ['c'], ['commande_devinee']], 'les versions d\'un produit physique se montrent toutes ; l\'option, elle, est devinée');
  assert.deepEqual(vendu('d1', ['2'], '9'), [['b'], [], ['ajout_perdu']]);
  const taille = (option: string | null) => { const carnet = new Carnet(); return [ceQueVend('checkout', { produit: 'd1', prix: ['1'], options: [{ produit: 'p2', prix: option }] }, (p) => (p === 'd1' ? deux : [{ id: 's', plan: '5', devise: 'usd', epuise: true }, { id: 'm', plan: '6', devise: 'usd' }, { id: 'l', plan: '7', devise: 'usd' }]), () => 'Shirt', carnet)?.bumps[0].price_id, carnet.notes().map((x) => x.c)]; };
  assert.deepEqual([taille('7'), taille('8'), taille(null)], [['l', []], ['m', ['commande_trop']], ['m', ['commande_trop']]], 'un produit physique en option n\'a qu\'une version ici');
  assert.deepEqual(vendu('d1', ['9'], '4'), [undefined, undefined, ['commande_prix']]);
  // Une chose trop détaillée se compte encore, sans être nommée.
  const plein = new Carnet();
  for (let i = 0; i < 100; i++) plein.noter('element', `thing ${i}`);
  assert.deepEqual([plein.notes().length, plein.notes().at(-1)], [61, { c: 'element', n: 40 }]);
});

test('une page qui tourne en rond ou sans fin ne bloque rien', () => {
  const etat = etatDeLaPage(pagePublique([{ type: 'Text', content: 'Hello' }]))!;
  const e = (etat.page as { entities: Record<string, { childIds?: string[]; type?: string }> }).entities;
  const racine = Object.keys(e).find((k) => e[k].type === 'Body')!;
  e.boucle = { type: 'Row', childIds: ['boucle', 'boucle', 'boucle'] };
  e[racine].childIds!.push('boucle');
  const ctx: ContextePage = { genre: 'page', champs: new Map(), personnel: (t) => t };
  assert.deepEqual([types(traduirePage(etat, ctx).blocks), traduirePage(etat, ctx).notes], [['text'], [{ c: 'page_coupee' }]]);
  const longs = ['<a '.repeat(60_000), `<b>${'!'.repeat(60_000)}</b>a`, '<div>'.repeat(60_000), `<p>${'_'.repeat(400)}a</p>`.repeat(200), '<!--'.repeat(60_000), `<a href="${'x'.repeat(200_000)}`];
  for (const l of longs) {
    const t = Date.now();
    htmlVersMarkdown(l); texteDe(l); lireHtml(l);
    assert.ok(Date.now() - t < 4000, `${l.slice(0, 12)} : ${Date.now() - t} ms`);
  }
  assert.equal(etatDeLaPage('<html>nothing</html>'), null);
  assert.equal(etatDeLaPage('window.__PRELOADED_STATE__ = {oops</script>'), null);
  for (const type of ['not_found', 'WebsiteNotFound']) assert.equal(etatDeLaPage(pagePublique([], { type })), null, type);
});

test('un texte reste le même une fois en Markdown, et ses images copiées s\'y voient', () => {
  const md = (h: string) => htmlVersMarkdown(h);
  assert.equal(md('<p>1. not a list</p><p># not a title</p><p>a*b_c_d*e</p>'), '1\\. not a list\n\n\\# not a title\n\na\\*b_c_d\\*e');
  assert.equal(md('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>'), '- a\n  - b\n- c'.replace('a\n  - b', 'a\n\n  - b'));
  assert.equal(md('<p><strong> spaced </strong>word</p>'), '**spaced** word');
  assert.equal(md('<p>caf&eacute; &#8211; &#x1F600;</p>'), 'café – 😀');
  assert.equal(htmlVersMarkdown('<a href="https://x.example.com" style="background:#000;padding:10px">Join</a>', { boutons: true }), '[Join](https://x.example.com "button")');
  for (const fond of ['transparent', 'none', '#fff', 'rgba(0, 0, 0, 0)']) assert.equal(htmlVersMarkdown(`<a href="https://x.example.com" style="background: ${fond}; padding: 10px">Join</a>`, { boutons: true }), '[Join](https://x.example.com)', fond);
  assert.equal(md('<p><a href="https://x.example.com/?a=1&copy=2&amp;b=3">go</a> R&D &copy; 2026</p>'), '[go](https://x.example.com/?a=1&copy=2&b=3) R&D © 2026');
  const ici = '/f/media/0b6f3c1e-8f0a-4a52-9d0e-1a2b3c4d5e6f.png';
  assert.match(markdownVersHtml(`![Camera](${ici})`), new RegExp(`<img src="${ici}" alt="Camera"`));
  for (const u of ['/f/media/../../admin', '/api/image/x', '//evil.example.com/x.png', 'javascript:x', 'http://x.example.com/a.png']) assert.ok(!markdownVersHtml(`![x](${u})`).includes('<img'), u);
  assert.equal(couleurVue('rgba(0, 0, 0, 0.5)'), '#808080');
  assert.equal(couleurVue('rgba(0, 0, 0, 0)'), null);
});

test('les contacts et les champs', () => {
  const c = (o: object) => traduireContact({ id: 1, email: 'A@Example.com ', fields: [], tags: [], ...o }, new Map([['camera', { cle: 'camera', ici: null }], ['size', { cle: 'size', ici: { key: 'size', label: 'Size', type: 'number', options: [] } as never }]]));
  assert.equal(c({}).data!.email, 'a@example.com');
  assert.equal(c({ email: 'nope' }).data, null);
  const champ = (slug: string, value: string) => ({ slug, fieldName: slug, value });
  const x = c({ fields: [champ('phone_number', '06 12 34 56 78'), champ('country', 'FR'), champ('first_name', 'Léa <b>'), champ('size', 'big'), champ('camera', 'X')], registeredAt: '2999-01-01T00:00:00+00:00', unsubscribed: true, bounced: true });
  assert.deepEqual([x.data!.phone, x.data!.first, x.data!.fields, x.data!.at, x.data!.status], ['+33612345678', 'Léa b', { camera: 'X' }, null, 'unsubscribed']);
  assert.deepEqual(x.notes.map((n) => n.c), ['contact_valeur']);
  // Leur liste donne les numéros sans leur « + » : 33612345678, même quand la personne n'a pas de pays.
  const tel = (value: string, pays?: string) => { const y = c({ unsubscribed: false, bounced: false, needsConfirmation: false, fields: [champ('phone_number', value), ...(pays ? [champ('country', pays)] : [])] }); return [y.data!.phone, ...y.notes.map((n) => n.c)]; };
  assert.deepEqual([tel('33612345678'), tel('33612345678', 'FR'), tel('0612345678'), tel('0701234567', 'CI')], [['+33612345678'], ['+33612345678'], [null, 'contact_telephone'], ['+2250701234567']]);
  assert.deepEqual(['Date d’arrivée', '2nd choice', 'email', 'source'].map(cleDeChamp), ['date_d_arrivee', 'f_2nd_choice', 'email_sio', 'source_sio']);
  const inconnus = new Set<string>();
  assert.equal(personnel('{first_name} {{Surname}} {camera} {{constructor}} {nope}', CHAMPS, inconnus), '{{first_name}} {{last_name}} {{camera}} {{constructor}} {nope}');
  assert.deepEqual([...inconnus], ['{{constructor}}', '{nope}']);
  // Les identifiants que la personne a choisis elle-même : « phone » est à elle, le nôtre est « phone_number » là-bas.
  const aElle: Champs = new Map([['phone', { cle: 'phone_sio', ici: null }], ['MyCamera', { cle: 'mycamera', ici: null }]]);
  assert.equal(personnel('{phone} {phone_number} {firstname} {MyCamera}', aElle), '{{phone_sio}} {{phone}} {{first_name}} {{mycamera}}');
  const acces = (o: object) => traduireAcces({ contact: { id: 1, email: 'a@example.com' }, course: { id: 2 }, accessType: 'full_access', active: true, ...o })!;
  assert.deepEqual([acces({}).ouvrir, acces({ active: false }).ouvrir, acces({ accessType: 'partial_dripping_access' }).ouvrir, acces({ accessType: 'dripping_content' }).ouvrir], [true, false, false, true]);
  assert.deepEqual(['limited_access', 'Partial access', 'trial', ''].map((accessType) => [acces({ accessType }).ouvrir, acces({ accessType }).notes.map((n) => n.c)]), Array(4).fill([false, ['acces_partiel']]), 'un accès inconnu n\'est jamais toute la formation');
  assert.equal(traduireAcces({ contact: { id: 1 }, course: { id: 2 } }), null);
});

test('les prix, les codes et les produits', () => {
  const p = (o: object) => traduirePrix({ id: 1, name: 'Plan', type: 'one_shot', amount: 4900, currency: 'eur', recurringOptions: null, ...o });
  const r = (o: object) => ({ interval: 'month', intervalCount: 1, trialPeriod: 0, trialInterval: 'day', limitOfPayments: null, ...o });
  assert.deepEqual([p({}).data!.type, p({}).data!.currency], ['one_time', 'EUR']);
  assert.deepEqual([p({ amount: 0 }).data?.amount_cents, p({ amount: 49 }).data, p({ amount: 12.5 }).data, p({ currency: 'xof' }).data], [0, null, null, null]);
  const an = p({ type: 'subscription', recurringOptions: r({ intervalCount: 12, trialPeriod: 2, trialInterval: 'week' }) }).data!;
  assert.deepEqual([an.type, an.interval, an.interval_count, an.trial_days], ['subscription', 'year', 1, 14]);
  assert.deepEqual(p({ type: 'subscription', recurringOptions: r({ intervalCount: 24 }) }).notes.map((n) => n.c), ['prix_rythme']);
  assert.equal(p({ type: 'limited_subscription', recurringOptions: r({ limitOfPayments: 1 }) }).data!.type, 'one_time');
  assert.equal(p({ type: 'limited_subscription', recurringOptions: r({ limitOfPayments: 12 }) }).data!.installments, 12);
  assert.equal(p({ type: 'limited_subscription', recurringOptions: r({ limitOfPayments: 61 }) }).data, null);
  assert.deepEqual(p({ taxBehavior: 'exclusive' }).notes.map((n) => n.c), ['prix_taxe']);

  const c = (o: object) => traduireCode({ code: 'spring', innerName: '', discountAmount: 10, discountType: 'percent', active: true, ...o });
  assert.deepEqual([c({}).data!.code, c({}).data!.value, c({ discountAmount: 101 }).data, c({ discountType: 'fixed', discountAmount: 500 }).data], ['SPRING', 10, null, null]);
  assert.deepEqual([c({ discountType: 'fixed', discountAmount: 500, currency: 'usd' }).data!.value, c({ active: false }).data!.actif, c({ limitOfUse: 0 }).data!.max], [500, false, null]);

  const n = traduireNumerique({ name: 'Pack', resources: [
    { type: 'membership_course', courseId: 1, enrollmentAccessType: 'partial_access', modules: [3] }, { type: 'membership_course', courseId: 2, enrollmentAccessType: 'dripping_content' },
    { type: 'membership_course', courseId: 5, enrollmentAccessType: 'limited_access', modules: [] }, { type: 'membership_course', courseId: 6, enrollmentAccessType: null, modules: [] },
    { type: 'membership_course_bundle', courseBundleId: 4 }, { type: 'booking_event' }, { type: 'downloadable_file', dataFileId: 9 }, { type: 'systemeio_tag', value: '7' }, { type: 'something_new' },
  ], pricePlans: [] }, 'd1', new Map());
  assert.deepEqual([n.data.cours, n.data.tags], [['2', '6'], ['7']]);
  assert.deepEqual(n.notes.map((x) => x.c), ['produit_partiel', 'produit_progressif', 'produit_pack', 'produit_rendezvous', 'produit_fichier_absent', 'produit_autre', 'produit_sans_prix']);
});

test('les e-mails, leur rythme et les règles', async () => {
  const m = traduireMail({ subject: 'Hi {first_name}', previewText: '', editorType: 'classic', bodyHtml: '<p>Hello {nope}</p><p><a href="%UNSUBSCRIBE%">Leave</a></p>' }, CHAMPS);
  assert.deepEqual([m.data.subject, m.data.body_md, m.pret], ['Hi {{first_name}}', 'Hello {nope}\n\nLeave', false], 'un champ inconnu ne part pas tel quel');
  // Un champ personnel suit aussi dans une adresse ; une adresse qui se perd se dit, et l'e-mail attend.
  assert.deepEqual(['http://a.example.com/x', '//a.example.com', 'www.example.com/x', 'me@example.com', 'https://example.com/', '#part', 'example.com'].map(adresseEntiere),
    ['https://a.example.com/x', 'https://a.example.com', 'https://www.example.com/x', 'mailto:me@example.com', 'https://example.com/', '#part', 'example.com']);
  const lien = (href: string) => { const x = traduireMail({ subject: 'Hi', bodyHtml: `<p><a href="${href}">Go</a></p>` }, CHAMPS); return [x.data.body_md, x.pret, x.notes.map((n) => n.c)]; };
  assert.deepEqual(['https://example.com/{camera}?e={email}', '{camera}', '//example.com/a', '%UNSUBSCRIBE%', 'example.com/a', '#part'].map(lien), [
    ['[Go](https://example.com/{{camera}}?e={{email}})', true, []], ['[Go]({{camera}})', true, []], ['[Go](https://example.com/a)', true, []], ['Go', true, []], ['Go', false, ['mail_lien']], ['Go', false, ['mail_lien']],
  ]);
  const long = traduireMail({ subject: 'Hi', bodyHtml: `<p>${'word '.repeat(11_000)}</p>` }, CHAMPS);
  assert.deepEqual([long.data.body_md.length, long.notes.map((n) => n.c)], [50_000, ['mail_coupe']]);
  assert.deepEqual(traduireRythme({ delay: { value: 3, unit: 'day' }, sendAtLocalTime: '09:30', skipWeekdays: ['sunday'] }), { clair: true, rythme: { delay_minutes: 4320, send_time: '09:30', days: [1, 2, 3, 4, 5, 6] } });
  assert.deepEqual(traduireRythme(null), { clair: true, rythme: { delay_minutes: 0, send_time: null, days: [0, 1, 2, 3, 4, 5, 6] } });
  const carnet = new Carnet();
  const d = traduireDeclencheurs([
    { type: 'lecture_completed', details: { courseId: 1, moduleId: 2, lectureId: 3 } }, { type: 'sale_canceled', details: { funnelStepId: 4 } }, { type: 'tag_added', details: { tagId: null } },
    { type: 'form_subscribed', details: { funnelStepId: 5, checkboxId: 'c1' } }, { type: 'form_subscribed', details: { funnelStepId: 5, buttonId: 'b1' } }, { type: 'booking_created', details: { bookingEventId: 1 } },
  ], carnet);
  assert.deepEqual(d.map((x) => [x.type, x.cible?.id]), [['lesson.completed', '3'], ['charge.refunded', '4'], ['subscription.canceled', '4'], ['form.submitted', '5']], 'une cible absente voudrait dire « n\'importe laquelle »');
  assert.deepEqual(carnet.notes().map((n) => n.c), ['regle_cible', 'regle_declencheur', 'regle_bouton', 'regle_declencheur']);
  const inscrits = (o: object) => { const k = new Carnet(); return [traduireDeclencheurs([{ type: 'form_subscribed', details: { funnelStepId: 5, formIds: null, buttonId: null, checkboxId: null, ...o } }], k).length, k.notes().map((n) => n.c)]; };
  assert.deepEqual([{}, { formIds: [] }, { formIds: ['f1'] }, { checkboxId: 7 }].map(inscrits), [[1, []], [1, []], [1, ['regle_bouton']], [0, ['regle_declencheur']]]);
  const note = new Carnet(), a = (type: string, details: object, message: object | null = null) => traduireAction({ type, details }, message as never, CHAMPS, note);
  const formation = (o: object) => a('enroll_in_course', { courseId: 1, courseAccessType: 'full_access', courseModuleIds: null, ...o });
  for (const o of [{ courseAccessType: 'partial_access' }, { courseAccessType: 'partial_dripping_access' }, { courseAccessType: null }, { courseAccessType: 'limited_access' }, { courseModuleIds: [3] }]) assert.equal(formation(o), null, 'jamais toute la formation à qui n\'en avait qu\'une part');
  assert.ok(formation({}) && !note.notes().some((x) => x.c === 'regle_progressif'));
  assert.ok(formation({ courseAccessType: 'dripping_content', courseModuleIds: [] }) && note.notes().some((x) => x.c === 'regle_progressif'));
  assert.deepEqual(['grant_access_to_community', 'revoke_access_to_community'].map((t) => a(t, { communityId: 5 })), [{ type: 'give_course', cible: { quoi: 'course', id: 'c5' } }, null]);
  assert.deepEqual(traduireDeclencheurs([{ type: 'enrolled_in_community', details: { communityId: 5 } }], note).map((x) => [x.type, x.cible?.id]), [['course.access_granted', 'c5']]);
  assert.deepEqual(a('send_sms', { smsTemplateId: 1 }, { content: 'Hi {first_name}' }), { type: 'send_sms', body: 'Hi {{first_name}}' });
  assert.ok(note.notes().some((x) => x.c === 'regle_sms'), 'un accord pour les SMS ne se lit pas là-bas');
  assert.equal(a('send_webhook', { webhookUrl: 'http://127.0.0.1/x' }), null);
  assert.equal(adresseNue('https://WWW.Example.com/a/?x=1#y'), 'example.com/a');
  const longue = new Carnet(), trouver = async () => ({ id: '00000000-0000-4000-8000-000000000001' });
  const declencheurs = Array.from({ length: 11 }, () => ({ type: 'tag.added' as const, cible: { quoi: 'tag' as const, id: '1' }, cle: 'tag_id' as const }));
  assert.equal((await monter({ declencheurs, actions: [], actif: true } as never, trouver, longue)).triggers.length, 10);
  assert.deepEqual(longue.notes(), [{ c: 'regle_longue' }]);
  assert.deepEqual([[], [{ c: 'regle_eteinte' }], [{ c: 'regle_eteinte' }, { c: 'regle_cible' }]].map((notes) => sansRien(notes as never).map((n) => n.c)), [['regle_vide'], ['regle_eteinte', 'regle_vide'], ['regle_eteinte', 'regle_cible']], 'une règle laissée de côté dit toujours pourquoi');
});
