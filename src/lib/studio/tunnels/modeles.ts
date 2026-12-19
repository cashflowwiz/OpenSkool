// Les étapes posées à la création d'un tunnel, selon son but, et la page de départ de chaque étape : présentable telle
// quelle, sans témoignage, chiffre ni promesse inventés.
import { NOTE_INSCRIPTION, STYLE_DEFAUT, TEXTE_SMS, champEmail, idBloc, type Bloc, type ChampInscription, type Page, type StylePage } from './pages';

export const BUTS = ['audience', 'sell', 'webinar', 'custom'] as const;
export type But = (typeof BUTS)[number];
export const NOMS_BUT: Record<But, { nom: string; phrase: string }> = {
  audience: { nom: 'Grow an audience', phrase: 'An opt-in page, then a thank-you page.' },
  sell: { nom: 'Sell', phrase: 'A sales page, a checkout, an upsell, a downsell, then a thank-you page.' },
  webinar: { nom: 'Run a webinar', phrase: 'A registration page, the session page, then a thank-you page.' },
  custom: { nom: 'Start empty', phrase: 'No step: you add your own.' },
};

export const GENRES = ['optin', 'sales', 'checkout', 'upsell', 'downsell', 'thankyou', 'page'] as const;
export type Genre = (typeof GENRES)[number];
export const NOMS_GENRE: Record<Genre, string> = {
  optin: 'Opt-in', sales: 'Sales page', checkout: 'Checkout', upsell: 'Upsell', downsell: 'Downsell', thankyou: 'Thank you', page: 'Free page',
};
export const estGenre = (v: unknown): v is Genre => typeof v === 'string' && (GENRES as readonly string[]).includes(v);
export const estBut = (v: unknown): v is But => typeof v === 'string' && (BUTS as readonly string[]).includes(v);

export interface EtapeModele { kind: Genre; name: string; slug: string; modele: Modele }
export type Modele = Genre | 'webinar_optin' | 'webinar_page' | 'webinar_thankyou' | 'optin_thankyou';

export const ETAPES_PAR_BUT: Record<But, EtapeModele[]> = {
  audience: [
    { kind: 'optin', name: 'Opt-in', slug: 'sign-up', modele: 'optin' },
    { kind: 'thankyou', name: 'Thank you', slug: 'thank-you', modele: 'optin_thankyou' },
  ],
  sell: [
    { kind: 'sales', name: 'Sales page', slug: 'offer', modele: 'sales' },
    { kind: 'checkout', name: 'Checkout', slug: 'checkout', modele: 'checkout' },
    { kind: 'upsell', name: 'Upsell', slug: 'upgrade', modele: 'upsell' },
    { kind: 'downsell', name: 'Downsell', slug: 'last-offer', modele: 'downsell' },
    { kind: 'thankyou', name: 'Thank you', slug: 'thank-you', modele: 'thankyou' },
  ],
  webinar: [
    { kind: 'optin', name: 'Registration', slug: 'register', modele: 'webinar_optin' },
    { kind: 'page', name: 'Session', slug: 'session', modele: 'webinar_page' },
    { kind: 'thankyou', name: 'Thank you', slug: 'thank-you', modele: 'webinar_thankyou' },
  ],
  custom: [],
};

const titre = (text: string, o: Partial<Extract<Bloc, { type: 'heading' }>> = {}): Bloc => ({ id: idBloc(), type: 'heading', text, level: 1, size: 'xl', align: 'center', ...o });
const texte = (md: string, o: Partial<Extract<Bloc, { type: 'text' }>> = {}): Bloc => ({ id: idBloc(), type: 'text', md, size: 'lg', align: 'center', muted: true, ...o });
const bouton = (label: string, o: Partial<Extract<Bloc, { type: 'button' }>> = {}): Bloc => ({ id: idBloc(), type: 'button', label, note: '', action: 'next', step: '', url: '', size: 'lg', full: false, align: 'center', look: 'solid', ...o });
const liste = (items: string[]): Bloc => ({ id: idBloc(), type: 'bullets', items, icon: 'check', size: 'md' });
const espace = (height: number): Bloc => ({ id: idBloc(), type: 'spacer', height });
const section = (blocks: Bloc[], o: Partial<Extract<Bloc, { type: 'section' }>> = {}): Bloc => ({ id: idBloc(), type: 'section', background: '', padding: 'lg', width: 'page', blocks, ...o });
const inscription = (button: string, fields?: ChampInscription[]): Bloc => ({
  id: idBloc(), type: 'optin', title: '', fields: fields ?? [{ name: 'first_name', label: 'First name', required: false, country: '' }, champEmail()],
  button, note: NOTE_INSCRIPTION, sms_text: TEXTE_SMS, look: 'card',
});

export function pageModele(modele: Modele, nom: string): Page {
  const style = (s: Partial<StylePage> = {}): StylePage => ({ ...STYLE_DEFAUT, ...s });
  switch (modele) {
    case 'optin': return { style: style({ width: 'narrow' }), blocks: [section([
      titre(nom), texte('Leave your email and we’ll send it to you right away. It’s free.'), espace(8), inscription('Send it to me'),
    ])] };
    case 'optin_thankyou': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Thank you, {{first_name|you’re in}}'), texte('Check your inbox: your email is on its way. If you don’t see it in a few minutes, look in your spam folder.'),
    ])] };
    case 'sales': return { style: style(), blocks: [
      section([titre(nom), texte('Everything you need to get started, in one place.'), espace(8), bouton('Get access')]),
      section([
        titre('What’s inside', { level: 2, size: 'lg' }), espace(4),
        liste(['Clear steps to follow, in order', 'Yours to use at your own pace', 'Access right after your order']),
      ], { background: '#f5f5f7', width: 'narrow' }),
      section([
        titre('Questions', { level: 2, size: 'lg' }),
        { id: idBloc(), type: 'faq', items: [
          { q: 'When do I get access?', a: 'Right after your order. You also receive an email with everything you need.' },
          { q: 'How do I pay?', a: 'On the next page, by card.' },
        ] },
        espace(8), bouton('Get access'),
      ], { width: 'narrow' }),
    ] };
    case 'checkout': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Complete your order', { size: 'lg' }), texte('You’re one step away.', { size: 'md' }), espace(4),
      { id: idBloc(), type: 'checkout', button: 'Complete my order' },
    ], { padding: 'md' })] };
    case 'upsell': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Wait, {{first_name|one more thing}}', { size: 'lg' }), texte('Your order is confirmed. Add this to it in one click, without typing your card again.'), espace(4),
      { id: idBloc(), type: 'offer', yes: 'Yes, add this to my order', no: 'No thanks' },
    ])] };
    case 'downsell': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Before you go', { size: 'lg' }), texte('Here is a lighter version of the same offer.'), espace(4),
      { id: idBloc(), type: 'offer', yes: 'Yes, I want this one', no: 'No thanks, finish my order' },
    ])] };
    case 'thankyou': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Thank you, {{first_name|it’s all set}}'), texte('Your order is confirmed. Your receipt and your access are on their way by email.'), espace(8),
      { id: idBloc(), type: 'receipt' },
    ])] };
    case 'webinar_optin': return { style: style({ width: 'narrow' }), blocks: [section([
      titre(nom), texte('Save your seat: it’s free and online.'), espace(8), inscription('Save my seat'),
    ])] };
    case 'webinar_page': return { style: style(), blocks: [section([
      titre('You’re registered, {{first_name|welcome}}'), texte('The session plays on this page. Keep the link.'), espace(8),
      { id: idBloc(), type: 'video', url: '' }, espace(8), bouton('I watched the session'),
    ])] };
    case 'webinar_thankyou': return { style: style({ width: 'narrow' }), blocks: [section([
      titre('Thank you for watching'), texte('We’ll send what comes next by email.'),
    ])] };
    case 'page': return { style: style(), blocks: [section([titre(nom), texte('Your text.')])] };
  }
}
