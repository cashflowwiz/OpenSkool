// Un faux compte systeme.io, pour essayer la reprise sans compte ni réseau : les réponses ont la forme que décrit la
// documentation de son API, et les noms sont inventés. Les pages publiques ont l'arbre d'éléments que lit reprise/page.ts.
import type { Env } from '../src/lib/studio/reprise/base';

type O = Record<string, unknown>;
export const CLE_ESSAI = ['essai', 'cle', 'de', 'reprise', '0123456789'].join('-');

const personne = (id: number, email: string, o: { champs?: Record<string, string>; tags?: number[]; desinscrit?: boolean; rebond?: boolean; attente?: boolean; le?: string; page?: string } = {}) => ({
  id, email, registeredAt: o.le ?? '2025-03-04T10:00:00+00:00', locale: 'en', sourceURL: o.page ?? null, unsubscribed: o.desinscrit ?? false, bounced: o.rebond ?? false, needsConfirmation: o.attente ?? false,
  fields: Object.entries({ first_name: null, surname: null, phone_number: null, country: null, ...o.champs }).filter(([, v]) => v !== null).map(([slug, value]) => ({ fieldName: slug, slug, value })),
  tags: (o.tags ?? []).map((t) => ({ id: t, name: `tag ${t}` })),
});
const formule = (id: number, o: O = {}): O => ({ id, name: `Plan ${id}`, innerName: `plan-${id}`, type: 'one_shot', amount: 4900, currency: 'usd', recurringOptions: null, category: 'digital', taxBehavior: 'inclusive', ...o });
const donne = (type: string, o: O = {}): O => ({ id: 1, type, value: null, courseId: null, courseBundleId: null, enrollmentAccessType: null, expirationPeriod: null, accessFrom: null, modules: [], dataFileId: null, ...o });
const contenu = (subject: string, bodyHtml: string, editorType = 'classic') => ({ subject, previewText: '', editorType, bodyHtml });

// ── Les pages publiques ─────────────────────────────────────────────────────────────────────────────────────
let rang = 0;
type Noeud = O & { enfants?: Noeud[] };
/** Le HTML d'une page publique : un arbre d'éléments rangé à plat, écrit pour un script. Elle porte le numéro de son étape.
 *  `tete` et `pied` : le code que le vendeur y a posé ; `deux` : la double inscription, réglée pour toute la page. */
export function pagePublique(noeuds: Noeud[], o: { fichiers?: O; seo?: O; offre?: O; option?: O; corps?: O; reglages?: O; type?: string; langue?: string; etape?: number; deux?: boolean; tete?: string; pied?: string } = {}): string {
  const entities: Record<string, O> = {};
  const ranger = (n: Noeud, parentId: string | null): string => {
    const { enfants, ...reste } = n, id = String(n.id ?? `e${++rang}`);
    entities[id] = { ...reste, id, parentId };
    entities[id].childIds = (enfants ?? []).map((e) => ranger(e, id));
    return id;
  };
  ranger({ type: 'Body', ...o.corps, enfants: noeuds }, null);
  const etat = { page: { type: o.type ?? 'page', locale: o.langue ?? 'en', entities, seo: { title: '', author: '', keywords: '', description: '', socialImage: null, ...o.seo }, doubleOptIn: o.deux ?? false, globalSettings: o.reglages ?? {} }, management: { funnelStepId: o.etape ? String(o.etape) : '%FUNNEL_STEP_ID%' }, files: o.fichiers ?? {}, payment: o.offre ? { offer: JSON.stringify(o.offre), offerBump: o.option ? JSON.stringify(o.option) : '%OFFER_BUMP%', offerBumps: o.option ? JSON.stringify([o.option]) : '%OFFER_BUMPS%' } : {} };
  const leur = 'data-cookieconsent="ignore"';
  return `<!doctype html><html><head><title>x</title><script ${leur}>window.a = 1</script>${o.tete ?? ''}</head><body><div id="app"></div><script ${leur} charSet="UTF-8">window.__PRELOADED_STATE__=${JSON.stringify(etat).replace(/</g, '\\x3c').replace(/'/g, "\\'")}</script><script ${leur} src="https://example.com/page.js" defer=""></script>${o.pied ? `<div>${o.pied}</div>` : ''}</body></html>`;
}
const texte = (content: string, o: O = {}): Noeud => ({ type: 'Text', content, ...o });
const titre = (content: string, o: O = {}): Noeud => ({ type: 'Headline', content, fontSize: 48, textAlign: 'center', ...o });
const section = (...enfants: Noeud[]): Noeud => ({ type: 'Section', enfants });

export const PHOTO = 'https://images.example.com/photo.png', TIRAGE = 'https://images.example.com/print.png', LISTE = 'https://images.example.com/checklist.png';
const pages = (): Record<string, string> => {
  const commande = pagePublique([section(titre('<h1>Order</h1>'), { type: 'Checkbox', content: '<p>I accept the <a href="https://example.com/terms">terms of sale</a></p>' },
    { type: 'OrderBump', title: 'Yes, add the checklist', enfants: [{ type: 'Row', enfants: [{ type: 'Column', size: 4, enfants: [{ type: 'Image', externalUrl: LISTE }] }, { type: 'Column', size: 8, enfants: [texte('<p>Don\'t forget a <strong>thing</strong>.</p>'), { type: 'BulletList', content: '<ul><li>Light</li><li>Focus</li></ul>' }] }] }] },
    { type: 'PaymentButton', text: 'Pay now' })], { offre: { pricePlans: [{ id: 31 }, { id: 33 }] }, option: { id: 64, pricePlans: [{ id: 43 }] }, etape: 84 });
  return {
    'https://photo.example.com/free-guide': pagePublique([
      section(titre('<h1>Shoot better photos</h1>'), texte('<p>Hi {first_name}, get the <strong>free guide</strong>.</p>'), { type: 'Image', fileId: 1, alt: 'A camera', width: '500px' }),
      section({ type: 'Field', slug: 'first_name', placeholder: 'Your name', optional: true }, { type: 'Field', slug: 'email', placeholder: 'Your email' }, { type: 'Field', slug: 'camera', placeholder: 'Your camera' },
        { type: 'Button', text: 'Send me the guide', action: 'sendForm', redirectionType: 'nextStep', background: 'rgba(200, 30, 30, 1)' }),
    ], { fichiers: { 1: { id: 1, path: PHOTO } }, seo: { title: 'Free photo guide', description: 'Ten tips.' }, deux: true, etape: 81 }),
    'https://photo.example.com/thanks': pagePublique([section(titre('<h2>Check your inbox</h2>'), { type: 'Button', text: 'See the course', action: 'openUrl', linkUrl: '/the-course' })], { etape: 82 }),
    'https://photo.example.com/the-course': pagePublique([section(titre('<h1>The photo course</h1>'), { type: 'Button', text: 'Join', action: 'openUrl', linkUrl: 'https://elsewhere.example.org/join' }, { type: 'Survey', questions: [{ id: 'q', title: 'Which camera?', subTitle: '', answers: [{ id: 'a', title: 'A small one' }] }] }, { type: 'TwitterTweetButton', text: 'Look' },
      ...['https://photo.example.com/free-guide?late=1', 'https://elsewhere.example.org/closed'].map((redirectUrl) => ({ type: 'Countdown', countdownType: 'delay', delay: { days: 2 }, action: 'redirection', redirectUrl })))],
      { seo: { title: '%TITLE%', socialImage: 902 }, tete: '<script>track()</script>', etape: 83 }),
    'https://photo.example.com/12ab34cd-f18f5ca3-719ea6ee': commande,
    // Un visiteur qui n'a rien acheté est envoyé au bon de commande : l'offre ne se voit que dans l'aperçu.
    'https://photo.example.com/one-more': commande,
    'https://photo.example.com/one-more?preview=actual': pagePublique([section(titre('<h1>One more thing</h1>'), { type: 'UpsellAgreeButton', text: 'Yes please' }, { type: 'UpsellDisagreeButton', text: 'No thanks' })], { etape: 85 }),
    'https://photo.example.com/90ab12cd': pagePublique([section(titre('<h1>Thank you</h1>'), { type: 'OrderSummary' })], { etape: 86 }),
  };
};

// ── Le compte ───────────────────────────────────────────────────────────────────────────────────────────────
export const LONG = `Came from the ${'very '.repeat(12)}long tag name`;
/** `pages` : ce que chaque adresse montre. Son aperçu montre la même chose, sauf s'il est donné à part (« ?preview=actual »). */
export interface Compte { listes: Record<string, O[]>; fiches: Record<string, O>; pages: Record<string, string>; images: Record<string, Buffer | 'absente' | 'distante'> }

export function compteEssai(): Compte {
  const cours = { id: 11, active: true, name: 'Photo basics', description: '<p>Learn to <b>shoot</b>.</p>', path: 'photo-basics', image: { dataFileId: 1, url: PHOTO }, coursePublicUrl: 'https://photo.example.com/school/course/photo-basics',
    locale: 'fr', issueCertificateUponCompletion: true, emailRemindersEnabled: true, salesFunnelStepId: 83, embeddedCode: '<script>track()</script>' };
  const numerique = { id: 21, name: 'Photo course', source: 'digital-store', resources: [
    donne('membership_course', { courseId: 11, enrollmentAccessType: 'full_access' }), donne('systemeio_tag', { value: '2' }), donne('downloadable_file', { dataFileId: 902 }),
  ], pricePlans: [formule(31, { name: 'One payment' }), formule(32, { name: 'Monthly', type: 'subscription', amount: 900, recurringOptions: { trialPeriod: 7, trialInterval: 'day', interval: 'month', intervalCount: 1, limitOfPayments: null } }),
    formule(33, { name: 'Three payments', type: 'limited_subscription', amount: 2000, recurringOptions: { trialPeriod: 0, trialInterval: 'day', interval: 'month', intervalCount: 1, limitOfPayments: 3 } })] };
  const passe = { id: 22, name: 'Community pass', source: 'digital-store', confirmationEmailId: 131, resources: [donne('community_access', { value: '5' })], pricePlans: [formule(34, { currency: 'xof' })] };
  const memo = { id: 23, name: 'Checklist', source: 'digital-store', resources: [], pricePlans: [formule(40, { name: 'On its own', amount: 1700 }), formule(43, { name: 'With an order', amount: 700 })] };
  const tirage = { id: 41, name: 'Print', description: 'A print.', currency: 'usd', price: 2500, limitStock: true, stock: 5, weight: 0, shippingFeesDisabled: true, images: [904, 905], pricePlan: formule(41, { amount: 2500, category: 'physical' }),
    productVariants: [{ id: 'b1f0-wide', sku: 'W', price: 4500, stock: 0, imageId: 905, pricePlan: formule(37, { amount: 4500 }), productOptionValues: [{ value: 'Wide' }] }, { id: 'b1f0-small', sku: 'S', price: 2500, stock: 3, imageId: null, pricePlan: formule(35, { amount: 2500 }), productOptionValues: [{ value: 'Small' }] }, { id: 'b1f0-large', sku: 'L', price: 3500, stock: 2, imageId: null, pricePlan: formule(36, { amount: 3500 }), productOptionValues: [{ value: 'Large' }] }] };
  const epuise = { id: 42, name: 'Old print', description: null, currency: 'usd', price: 1500, limitStock: true, stock: 0, weight: 300, shippingFeesDisabled: false, images: [999], pricePlan: formule(38, { amount: 1500 }), productVariants: [] };
  const etapes = [
    { id: 81, name: 'Free guide', type: 'squeeze', url: 'https://photo.example.com/free-guide', position: 1, offerId: null },
    { id: 82, name: 'Thanks', type: 'opt_in_thank_you_page', url: 'https://photo.example.com/thanks', position: 2, offerId: null },
    { id: 83, name: 'The course', type: 'sales_page', url: 'https://photo.example.com/the-course', position: 3, offerId: null },
    { id: 84, name: 'Order form', type: 'offer-form', url: 'https://photo.example.com/12ab34cd-f18f5ca3-719ea6ee', position: 4, offerId: 61 },
    { id: 85, name: 'One more thing', type: 'upsell', url: 'https://photo.example.com/one-more', position: 5, offerId: 62 },
    { id: 86, name: 'Receipt', type: 'order_thank_you_page', url: 'https://photo.example.com/90ab12cd', position: 6, offerId: null },
  ];
  const inscrit = (id: number, { fields: _f, tags: _t, ...c }: O, courseId: number, o: O = {}) => ({ id, contact: c, course: { id: courseId, name: `course ${courseId}` }, accessType: 'full_access', active: true, ...o });
  const contacts = [
    personne(1, 'ana@example.com', { champs: { first_name: 'Ana', surname: 'Reed', phone_number: '+14155550101', country: 'US', camera: 'X100' }, tags: [1, 2], page: 'https://photo.example.com/free-guide' }),
    personne(2, 'ben@example.com', { champs: { first_name: 'Ben' }, tags: [1], desinscrit: true }),
    personne(3, 'cleo@example.com', { rebond: true, champs: { camera: 'Long story. '.repeat(50) } }),
    personne(4, 'dan@example.com', { attente: true }),
    // Un champ à elle, dont l'identifiant est presque celui d'un champ d'office, et un autre que la liste des champs tait.
    personne(5, 'eve@example.com', { champs: { first_name: 'Eve', phone_number: '0612345678', phone: 'At work: 12', lens: '50 mm' } }),
    personne(6, 'not an address'),
    ...Array.from({ length: 120 }, (_, i) => personne(100 + i, `reader${i}@example.com`, { tags: [1] })),
  ];
  const regle = (id: number, triggers: O[], actions: O[]) => ({ id, state: { isActive: true }, triggers, actions });
  return {
    listes: {
      '/tags': [{ id: 1, name: 'Lead', createdAt: '2025-01-01T00:00:00+00:00' }, { id: 2, name: 'Buyer', createdAt: '2025-01-01T00:00:00+00:00' }, { id: 3, name: LONG, createdAt: '2025-01-01T00:00:00+00:00' }],
      '/contact_fields': [...['first_name', 'surname', 'phone_number', 'country', 'city', 'company_name'].map((slug) => ({ slug, fieldName: slug.replace('_', ' ') })), { slug: 'camera', fieldName: 'Camera' }, { slug: 'phone', fieldName: 'Other phone' }],
      '/contacts': contacts,
      '/school/courses': [{ id: 11, name: 'Photo basics' }, { id: 12, name: 'Coming soon' }],
      '/school/courses/11/modules-with-lectures': [{ courseId: 11, courseType: 'classic_course', modules: [
        { id: 13, name: 'Light', position: 2, lectures: [{ id: 17, name: 'Golden hour', active: true, position: 1, delayBeforePreviousLecture: 0 }] },
        { id: 14, name: 'Start here', position: 1, lectures: [{ id: 15, name: 'Welcome', active: true, position: 1, delayBeforePreviousLecture: 0 }, { id: 16, name: 'Your camera', active: false, position: 2, delayBeforePreviousLecture: 2 }] },
      ] }],
      '/school/courses/12/modules-with-lectures': [],
      '/school/enrollments': [inscrit(201, contacts[0], 11), inscrit(202, contacts[1], 11), inscrit(203, contacts[3], 11, { accessType: 'partial_access' }), inscrit(204, contacts[4], 11, { active: false }), inscrit(205, contacts[0], 99)],
      '/community/communities': [{ id: 5, name: 'Photo club', domainName: 'photo.example.com', path: 'club', domainId: 1, communityPublicUrl: 'https://photo.example.com/community/club', imagePath: PHOTO, private: true, autoPostsApproval: true }],
      // Un membre n'a que le numéro de sa fiche : Ana suit aussi la formation, la fiche 6 n'a pas d'adresse, la 9999 n'existe plus.
      '/community/memberships': [1, 3, 100, 6, 9999].map((contact, i) => ({ id: 301 + i, community: { id: 5, name: 'Photo club', domainName: 'photo.example.com', path: 'club' }, contact: { id: contact } })),
      '/files': [{ id: 901, name: 'Workbook.pdf', type: 'document', source: 'membership', url: 'https://files.example.com/workbook.pdf' }, { id: 902, name: 'Presets.zip', type: 'document', source: 'digital_product_resource', url: 'https://files.example.com/presets.zip' },
        { id: 903, name: 'cover.png', type: 'image', source: 'funnel', url: PHOTO }, { id: 904, name: 'print.png', type: 'image', source: 'product', url: TIRAGE }],
      '/payment/digital-products': [{ id: 21, name: 'Photo course', source: 'digital-store' }, { id: 22, name: 'Community pass', source: 'digital-store' }, { id: 23, name: 'Checklist', source: 'digital-store' }],
      '/payment/physical-products': [{ id: 41, name: 'Print' }, { id: 42, name: 'Old print' }],
      '/payment/price-plans': [...[31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 43].map((id) => formule(id)), formule(41, { category: 'physical' })],
      '/payment/coupons': [
        { id: 51, innerName: 'Welcome', code: 'WELCOME10', discountAmount: 10, discountType: 'percent', expirationDate: null, limitOfUse: 100, active: true },
        { id: 52, innerName: 'Odd', code: 'été !', discountAmount: 10, discountType: 'percent', expirationDate: null, limitOfUse: null, active: true },
        { id: 53, innerName: 'Old', code: 'OLD5', discountAmount: 500, discountType: 'fixed', expirationDate: null, limitOfUse: null, active: false, currency: 'usd' },
        { id: 54, innerName: 'Nowhere', code: 'NOWHERE', discountAmount: 5, discountType: 'percent', expirationDate: null, limitOfUse: null, active: true },
      ],
      '/funnels': [{ id: 71, name: 'Photo funnel', isActive: true }, { id: 72, name: 'Webinar', isActive: false }],
      '/funnels/71/steps': etapes,
      '/funnels/72/steps': [{ id: 87, name: 'Sign up', type: 'webinar_registration', url: 'https://photo.example.com/closed', position: 1, offerId: null }, { id: 88, name: 'Room', type: 'webinar_session', url: 'https://photo.example.com/room', position: 2, offerId: null }],
      '/mailing/campaigns': [{ id: 91, name: 'Welcome' }],
      '/mailing/campaigns/91/steps': [{ id: 101, content: { subject: 'Hello' }, state: { isActive: true, position: 1 } }, { id: 102, content: { subject: 'Day two' }, state: { isActive: false, position: 2 } }],
      '/mailing/newsletters': [{ id: 111, content: { subject: 'Spring news' }, state: { isSent: false } }, { id: 112, content: { subject: 'Winter news' }, state: { isSent: true } }],
      '/mailing/newsletters/111/included-tags': [{ id: 1, name: 'Lead' }],
      '/mailing/newsletters/111/excluded-tags': [{ id: 2, name: 'Buyer' }],
      '/automation/rules': [121, 122, 123, 124, 125, 126].map((id) => ({ id })),
    },
    fiches: {
      '/school/courses/11': cours,
      '/school/courses/12': { id: 12, active: false, name: 'Coming soon', description: null, path: 'coming-soon', image: null, locale: 'en_US', issueCertificateUponCompletion: false, emailRemindersEnabled: false, coursePublicUrl: 'https://photo.example.com/school/course/coming-soon', salesFunnelStepId: 9999, embeddedCode: null },
      '/payment/digital-products/21': numerique, '/payment/digital-products/22': passe, '/payment/digital-products/23': memo, '/payment/physical-products/41': tirage, '/payment/physical-products/42': epuise,
      '/payment/offers/61': { id: 61, digitalProductId: 21, physicalProductId: null, bumps: [62, 63, 64], coupons: [51], saleLimit: null, saleSettings: { paymentMethods: ['stripe:card', 'stripe:applepay', 'stripe:klarna', 'paypal-rest', 'paypal-soap', 'new-one'] } },
      '/payment/offers/62': { id: 62, digitalProductId: null, physicalProductId: 41, bumps: [], coupons: [], saleLimit: null },
      '/payment/offers/63': { id: 63, digitalProductId: 22, physicalProductId: null, bumps: [], coupons: [], saleLimit: null },
      '/payment/offers/64': { id: 64, digitalProductId: 23, physicalProductId: null, bumps: [], coupons: [], saleLimit: null },
      '/mailing/campaign-steps/101': { id: 101, content: contenu('Hello {first_name}', `<p>Welcome! <a href="https://photo.example.com/the-course">See the course</a></p><p><img src="${PHOTO}" alt="Camera"></p>`), state: { isActive: true, position: 1 }, activation: { afterStepId: null, delay: { value: 0, unit: 'day' }, sendAtLocalTime: null, skipWeekdays: [] } },
      '/mailing/campaign-steps/102': { id: 102, content: contenu('Day two', '<p>Still here?</p>', 'visual'), state: { isActive: false, position: 2 }, activation: { afterStepId: 101, delay: { value: 1, unit: 'day' }, sendAtLocalTime: '09:00', skipWeekdays: ['saturday', 'sunday'] } },
      '/mailing/newsletters/111': { id: 111, content: contenu('Spring news', '<p>It is spring, {nickname}.</p>'), state: { isSent: false } },
      '/mailing/newsletters/111/schedule': { scheduledAt: '2027-03-20T09:00:00+00:00' },
      '/mailing/automation-emails/131': { id: 131, content: contenu('Your guide', '<p>Here it is.</p>') },
      '/automation/rules/121': regle(121, [{ type: 'tag_added', details: { tagId: 1 } }], [{ type: 'subscribe_to_campaign', details: { campaignId: 91 } }, { type: 'add_tag', details: { tagId: 2 } }]),
      '/automation/rules/122': regle(122, [{ type: 'form_subscribed', details: { funnelStepId: 81 } }], [{ type: 'send_email', details: { automationEmailId: 131 } }]),
      '/automation/rules/123': regle(123, [{ type: 'new_sale', details: { funnelStepId: 84 } }], [{ type: 'enroll_in_course', details: { courseId: 11, courseAccessType: 'full_access' } }, { type: 'revoke_access_to_course', details: { courseId: 12 } }]),
      '/automation/rules/124': regle(124, [{ type: 'booking_created', details: { bookingEventId: 5 } }], [{ type: 'add_tag', details: { tagId: 1 } }]),
      '/automation/rules/125': regle(125, [{ type: 'tag_removed', details: { tagId: 999 } }], [{ type: 'add_tag', details: { tagId: 1 } }]),
      '/automation/rules/126': { ...regle(126, [{ type: 'form_subscribed', details: { funnelStepId: 81, formIds: ['a1b2'], buttonId: null, checkboxId: null } }], [
        { type: 'enroll_in_course', details: { courseId: 11, courseAccessType: 'dripping_content', courseModuleIds: null } }, { type: 'grant_access_to_community', details: { communityId: 5 } }]), state: { isActive: false } },
    },
    pages: pages(), images: { [PHOTO]: PNG, [TIRAGE]: PNG, [LISTE]: PNG },
  };
}
/** La plus petite image PNG qui soit. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

// ── Le serveur ──────────────────────────────────────────────────────────────────────────────────────────────
export interface Demande { methode: string; adresse: string; chemin: string; cle: string | null; corps: boolean }
/** Répond à la place de systeme.io. `pannes` : ce qu'une adresse répond à la place, et combien de fois. */
export class FauxSysteme {
  demandes: Demande[] = [];
  pannes = new Map<string, { statut: number; fois: number; attendre?: number }>();
  constructor(public compte: Compte, public cle = CLE_ESSAI) {}

  fetch = async (entree: string | URL | Request, o: RequestInit = {}): Promise<Response> => {
    const u = new URL(entree instanceof Request ? entree.url : String(entree));
    if (u.origin !== 'https://api.systeme.io') throw new Error(`Adresse inattendue : ${u.origin}`);
    const chemin = u.pathname.replace(/^\/api/, ''), cle = new Headers(o.headers).get('x-api-key');
    this.demandes.push({ methode: o.method ?? 'GET', adresse: u.toString(), chemin, cle, corps: o.body != null });
    const json = (corps: unknown, statut = 200, entetes: Record<string, string> = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    if (cle !== this.cle) return json({ detail: 'Unauthorized' }, 401);
    const panne = this.pannes.get(chemin);
    if (panne && panne.fois > 0) { panne.fois--; return json({ detail: 'x' }, panne.statut, panne.attendre ? { 'Retry-After': String(panne.attendre) } : {}); }
    if (Object.prototype.hasOwnProperty.call(this.compte.fiches, chemin)) return json(this.compte.fiches[chemin]);
    const types = u.searchParams.get('types')?.split(',');
    const liste = Object.prototype.hasOwnProperty.call(this.compte.listes, chemin) ? this.compte.listes[chemin].filter((x) => !types || types.includes(String(x.type))) : null;
    if (!liste) return json({ detail: 'Not found' }, 404);
    // Ces listes-là reviennent d'un seul tenant : la documentation ne leur donne ni taille ni ordre.
    const entiere = chemin === '/contact_fields' || /^\/mailing\/campaigns\/\d+\/steps$/.test(chemin);
    if (entiere && u.search) return json({ detail: 'unknown parameter' }, 422);
    const limite = entiere ? 100 : Number(u.searchParams.get('limit') ?? 10), apres = u.searchParams.get('startingAfter');
    if (limite < 10 || limite > 100) return json({ detail: 'limit' }, 422);
    const debut = apres ? liste.findIndex((x) => String(x.id) === apres) + 1 : 0;
    return json({ items: liste.slice(debut, debut + limite), hasMore: liste.length > debut + limite });
  };
  /** Les pages et les images publiques de ce compte. */
  env: Env = {
    page: async (url) => this.compte.pages[url] ?? this.compte.pages[url.replace(/\?preview=actual$/, '')] ?? null,
    image: async (url) => this.compte.images[url] ?? 'absente',
  };
  /** Remplace fetch le temps d'un essai. */
  async pendant<T>(faire: () => Promise<T>): Promise<T> {
    const vrai = globalThis.fetch;
    globalThis.fetch = this.fetch as typeof fetch;
    try { return await faire(); } finally { globalThis.fetch = vrai; }
  }
}
