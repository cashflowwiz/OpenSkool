// Quitter systeme.io : ses pages, ses textes et ses réglages dans notre écriture. Ni base ni réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownVersHtml } from '../src/lib/markdown';
import { htmlVersMarkdown, lireHtml, texteDe } from '../src/lib/studio/reprise/html';
import { couleurVue, etatDeLaPage, traduirePage, type ContextePage, type PageTraduite } from '../src/lib/studio/reprise/page';
import { Carnet } from '../src/lib/studio/reprise/phrases';
import {
  adresseNue, cleDeChamp, personnel, traduireAcces, traduireAction, traduireCode, traduireContact, traduireDeclencheurs, traduireMail, traduireNumerique, traduirePrix, traduireRythme, type Champs,
} from '../src/lib/studio/reprise/traduire';
import { lirePage, tousLesBlocs, type Bloc } from '../src/lib/studio/tunnels/pages';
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
  assert.deepEqual(types(p.blocks), [['section', 'heading'], ['columns', ['text'], ['bullets']], 'faq', 'video', 'countdown']);
  const [s, c, f, , r] = p.blocks;
  assert.ok(s.type === 'section' && s.background === '#141414' && s.blocks[0].type === 'heading' && s.blocks[0].text === 'Two\nlines' && s.blocks[0].level === 1);
  assert.ok(c.type === 'columns' && c.ratio === '2-1' && c.cols[0][0].type === 'text' && c.cols[0][0].md === 'One **bold** word.\n\nSecond.');
  assert.ok(c.type === 'columns' && c.cols[1][0].type === 'bullets' && c.cols[1][0].items[1] === 'Second & last');
  assert.ok(f.type === 'faq' && f.items[0].a === 'No, *two hours*.');
  assert.ok(r.type === 'countdown' && r.mode === 'visitor' && r.minutes === 120);
  assert.deepEqual(codes(p), []);
});

test('une fenêtre laisse son formulaire dans la page, et chaque sorte d\'étape a sa pièce', () => {
  const p = page([{ type: 'Section', enfants: [{ type: 'Button', text: 'Get it', action: 'showPopup', popup: 'gone' }] }]);
  assert.deepEqual([types(p.blocks), codes(p)], [['button'], ['bouton_lien']], 'un bouton dont la fenêtre a disparu reste, et se signale');
  const etat = etatDeLaPage(pagePublique([{ type: 'Button', text: 'Get it', action: 'showPopup', popup: 'fen' }]))!;
  const entites = (etat.page as { entities: Record<string, unknown> }).entities;
  entites.fen = { id: 'fen', type: 'Popup', childIds: ['ch', 'bt'] };
  entites.ch = { id: 'ch', type: 'Field', slug: 'email', parentId: 'fen' };
  entites.bt = { id: 'bt', type: 'Button', action: 'sendForm', text: 'Send', redirectionType: 'customUrl', urlRedirect: 'http://example.com/next', parentId: 'fen' };
  const q = traduirePage(etat, { genre: 'optin', champs: new Map(), personnel: (t) => t });
  assert.ok(q.blocks[0].type === 'optin' && q.blocks[0].button === 'Send');
  assert.deepEqual([q.reglages.after_optin, q.reglages.redirect_url], ['url', 'https://example.com/next']);
  assert.deepEqual(codes(q).sort(), ['fenetre', 'lien_http']);
  // Le bon de commande, l'offre et le reçu n'apparaissent qu'une fois, là où ils ont un sens.
  const pieces = [{ type: 'PaymentButton', text: 'Pay' }, { type: 'PaymentButton', text: 'Pay' }, { type: 'UpsellAgreeButton', text: 'Yes' }, { type: 'UpsellDisagreeButton', text: 'No' }, { type: 'OrderSummary' }];
  assert.deepEqual(types(page(pieces, 'checkout').blocks), ['checkout']);
  assert.deepEqual(types(page(pieces, 'upsell').blocks), ['offer']);
  assert.deepEqual(types(page(pieces, 'thankyou').blocks), ['receipt']);
  assert.deepEqual(types(page([], 'checkout').blocks), ['checkout'], 'sans lui, la page ne vendrait rien');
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

test('une page qui tourne en rond ou sans fin ne bloque rien', () => {
  const etat = etatDeLaPage(pagePublique([{ type: 'Text', content: 'Hello' }]))!;
  const e = (etat.page as { entities: Record<string, { childIds?: string[]; type?: string }> }).entities;
  const racine = Object.keys(e).find((k) => e[k].type === 'Body')!;
  e.boucle = { type: 'Row', childIds: ['boucle', 'boucle', 'boucle'] };
  e[racine].childIds!.push('boucle');
  const ctx: ContextePage = { genre: 'page', champs: new Map(), personnel: (t) => t };
  assert.deepEqual(types(traduirePage(etat, ctx).blocks), ['text']);
  const longs = ['<a '.repeat(60_000), `<b>${'!'.repeat(60_000)}</b>a`, '<div>'.repeat(60_000), `<p>${'_'.repeat(400)}a</p>`.repeat(200), '<!--'.repeat(60_000), `<a href="${'x'.repeat(200_000)}`];
  for (const l of longs) {
    const t = Date.now();
    htmlVersMarkdown(l); texteDe(l); lireHtml(l);
    assert.ok(Date.now() - t < 4000, `${l.slice(0, 12)} : ${Date.now() - t} ms`);
  }
  assert.equal(etatDeLaPage('<html>nothing</html>'), null);
  assert.equal(etatDeLaPage('window.__PRELOADED_STATE__ = {oops</script>'), null);
  assert.equal(etatDeLaPage('window.__PRELOADED_STATE__ = {"page":{"type":"not_found","entities":{}}}</script>'), null);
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
  assert.deepEqual(['Date d’arrivée', '2nd choice', 'email', 'source'].map(cleDeChamp), ['date_d_arrivee', 'f_2nd_choice', 'email_sio', 'source_sio']);
  const inconnus = new Set<string>();
  assert.equal(personnel('{first_name} {{Surname}} {camera} {{constructor}} {nope}', CHAMPS, inconnus), '{{first_name}} {{last_name}} {{camera}} {{constructor}} {nope}');
  assert.deepEqual([...inconnus], ['{{constructor}}', '{nope}']);
  const acces = (o: object) => traduireAcces({ contact: { id: 1, email: 'a@example.com' }, course: { id: 2 }, accessType: 'full_access', active: true, ...o })!;
  assert.deepEqual([acces({}).ouvrir, acces({ active: false }).ouvrir, acces({ accessType: 'partial_dripping_access' }).ouvrir, acces({ accessType: 'dripping_content' }).ouvrir], [true, false, false, true]);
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
    { type: 'membership_course_bundle', courseBundleId: 4 }, { type: 'booking_event' }, { type: 'downloadable_file', dataFileId: 9 }, { type: 'systemeio_tag', value: '7' },
  ], pricePlans: [] }, 'd1', new Map());
  assert.deepEqual([n.data.cours, n.data.tags], [['2'], ['7']]);
  assert.deepEqual(n.notes.map((x) => x.c), ['produit_partiel', 'produit_progressif', 'produit_pack', 'produit_rendezvous', 'produit_fichier_absent', 'produit_sans_prix']);
});

test('les e-mails, leur rythme et les règles', () => {
  const m = traduireMail({ subject: 'Hi {first_name}', previewText: '', editorType: 'classic', bodyHtml: '<p>Hello {nope}</p><p><a href="%UNSUBSCRIBE%">Leave</a></p>' }, CHAMPS);
  assert.deepEqual([m.data.subject, m.data.body_md, m.pret], ['Hi {{first_name}}', 'Hello {nope}\n\nLeave', false], 'un champ inconnu ne part pas tel quel');
  assert.deepEqual(traduireRythme({ delay: { value: 3, unit: 'day' }, sendAtLocalTime: '09:30', skipWeekdays: ['sunday'] }), { delay_minutes: 4320, send_time: '09:30', days: [1, 2, 3, 4, 5, 6] });
  assert.deepEqual(traduireRythme(null), { delay_minutes: 0, send_time: null, days: [0, 1, 2, 3, 4, 5, 6] });
  const carnet = new Carnet();
  const d = traduireDeclencheurs([
    { type: 'lecture_completed', details: { courseId: 1, moduleId: 2, lectureId: 3 } }, { type: 'sale_canceled', details: { funnelStepId: 4 } }, { type: 'tag_added', details: { tagId: null } },
    { type: 'form_subscribed', details: { funnelStepId: 5, checkboxId: 'c1' } }, { type: 'form_subscribed', details: { funnelStepId: 5, buttonId: 'b1' } }, { type: 'booking_created', details: { bookingEventId: 1 } },
  ], carnet);
  assert.deepEqual(d.map((x) => [x.type, x.cible?.id]), [['lesson.completed', '3'], ['charge.refunded', '4'], ['subscription.canceled', '4'], ['form.submitted', '5']], 'une cible absente voudrait dire « n\'importe laquelle »');
  assert.deepEqual(carnet.notes().map((n) => n.c), ['regle_cible', 'regle_declencheur', 'regle_bouton', 'regle_declencheur']);
  const a = (type: string, details: object, message: object | null = null) => traduireAction({ type, details }, message as never, CHAMPS, new Carnet());
  assert.equal(a('enroll_in_course', { courseId: 1, courseAccessType: 'partial_access' }), null, 'jamais toute la formation à qui n\'en avait qu\'une part');
  assert.deepEqual(a('send_sms', { smsTemplateId: 1 }, { content: 'Hi {first_name}' }), { type: 'send_sms', body: 'Hi {{first_name}}' });
  assert.equal(a('send_webhook', { webhookUrl: 'http://127.0.0.1/x' }), null);
  assert.equal(adresseNue('https://WWW.Example.com/a/?x=1#y'), 'example.com/a');
});
