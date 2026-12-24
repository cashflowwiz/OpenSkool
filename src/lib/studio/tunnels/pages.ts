// La page d'une étape de tunnel : ses blocs, son style, et la validation de tout ce qui arrive du navigateur.
//
// Ce fichier sert des deux côtés (éditeur dans le navigateur, page publique et enregistrement au serveur) : il ne lit
// ni la base ni l'environnement. Une page n'est jamais gardée telle qu'elle arrive : lirePage() la rebâtit champ par
// champ, dans des bornes, et dit ce qui ne va pas. Le rendu (components/studio/tunnels/Rendu.tsx) repasse chaque
// adresse par adresseSure() : même un brouillon mal rempli ne peut pas produire un lien « javascript: ».
import { lireVideo } from '../../video';

export const TYPES_BLOC = ['heading', 'text', 'image', 'video', 'button', 'optin', 'checkout', 'offer', 'receipt', 'countdown', 'bullets',
  'testimonial', 'faq', 'pricing', 'columns', 'divider', 'spacer', 'section'] as const;
export type TypeBloc = (typeof TYPES_BLOC)[number];

export type Alignement = 'left' | 'center' | 'right';
export type Taille = 'sm' | 'md' | 'lg';
/** Où mène un bouton : l'étape suivante, une étape choisie, une adresse https, ou un bloc de la même page. */
export interface Destination { action: 'next' | 'step' | 'url' | 'block'; step: string; url: string; block?: string }

/** email, first_name, last_name, phone, ou custom:<clé> (contact_fields). `country` : le pays présélectionné du téléphone, vide = à choisir. */
export interface ChampInscription { name: string; label: string; required: boolean; country: string }

export interface Formule extends Destination {
  name: string;
  /** Un prix des offres (son montant vient de la base) ; vide : le texte saisi dans price_text. */
  price_id: string;
  price_text: string;
  note: string;
  features: string[];
  button: string;
  featured: boolean;
}

interface Base { id: string }
export interface BlocTitre extends Base { type: 'heading'; text: string; level: 1 | 2 | 3; size: Taille | 'xl'; align: Alignement }
export interface BlocTexte extends Base { type: 'text'; md: string; size: Taille; align: Alignement; muted: boolean }
export interface BlocImage extends Base { type: 'image'; url: string; alt: string; width: number; align: Alignement; rounded: boolean; link: string }
export interface BlocVideo extends Base { type: 'video'; url: string }
export interface BlocBouton extends Base, Destination { type: 'button'; label: string; note: string; size: 'md' | 'lg'; full: boolean; align: Alignement; look: 'solid' | 'outline' }
export interface BlocInscription extends Base { type: 'optin'; title: string; fields: ChampInscription[]; button: string; note: string; sms_text: string; look: 'card' | 'plain' }
export interface BlocCaisse extends Base { type: 'checkout'; button: string }
export interface BlocOffre extends Base { type: 'offer'; yes: string; no: string }
/** La commande de l'acheteur, sur la page de remerciement. */
export interface BlocRecu extends Base { type: 'receipt' }
export interface BlocRebours extends Base {
  type: 'countdown';
  /** fixed : une date ; visitor : une durée depuis le premier passage ; deadline : la durée de l'offre du tunnel. */
  mode: 'fixed' | 'visitor' | 'deadline';
  until: string;
  minutes: number;
  label: string;
  end: 'zero' | 'message' | 'step';
  message: string;
  step: string;
  align: Alignement;
}
export interface BlocListe extends Base { type: 'bullets'; items: string[]; icon: 'check' | 'dot' | 'number' | 'cross'; size: Taille }
export interface BlocTemoignage extends Base { type: 'testimonial'; quote: string; name: string; role: string; photo: string }
export interface BlocQuestions extends Base { type: 'faq'; items: { q: string; a: string }[] }
export interface BlocFormules extends Base { type: 'pricing'; plans: Formule[] }
export interface BlocColonnes extends Base { type: 'columns'; cols: Bloc[][]; ratio: '1-1' | '2-1' | '1-2'; valign: 'top' | 'center' }
export interface BlocFilet extends Base { type: 'divider' }
export interface BlocEspace extends Base { type: 'spacer'; height: number }
export interface BlocSection extends Base { type: 'section'; background: string; padding: 'none' | Taille; width: 'page' | 'narrow' | 'normal' | 'wide'; blocks: Bloc[] }

export type Bloc = BlocTitre | BlocTexte | BlocImage | BlocVideo | BlocBouton | BlocInscription | BlocCaisse | BlocOffre | BlocRecu | BlocRebours
  | BlocListe | BlocTemoignage | BlocQuestions | BlocFormules | BlocColonnes | BlocFilet | BlocEspace | BlocSection;

export interface StylePage {
  accent: string;
  background: string;
  font: 'system' | 'serif' | 'rounded';
  radius: 'none' | 'medium' | 'large';
  width: 'narrow' | 'normal' | 'wide';
}
export interface Page { blocks: Bloc[]; style: StylePage }

export const STYLE_DEFAUT: StylePage = { accent: '#111111', background: '#ffffff', font: 'system', radius: 'medium', width: 'normal' };
export const pageVide = (): Page => ({ blocks: [], style: { ...STYLE_DEFAUT } });

// ── Bornes ──────────────────────────────────────────────────────────────────────────────────────────────────
/** La plus petite largeur d'une image, en part de sa colonne : une icône de 30 pixels dans une page large. */
export const IMAGE_MIN = 2;
export const LIMITES = { octets: 400_000, blocs: 300, texte: 20_000, titre: 300, libelle: 120, elements: 50, formules: 4, champs: 12 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_BLOC = /^[a-z0-9]{4,24}$/;
/** Le nom d'un bloc dans l'adresse de sa page, sans le « # » : ce que visent les boutons et les liens qui y descendent. */
export const ancreDe = (id: string): string => `b-${id}`;
const HEX = /^#[0-9a-f]{6}$/i;
export const IMAGE_SITE = /^\/f\/media\/[0-9a-f-]{36}\.(webp|jpg|png)$/i;
const CHAMP = /^(email|first_name|last_name|phone|custom:[a-z][a-z0-9_]{0,39})$/;
export const estUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
export const estCouleur = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

export function idBloc(): string {
  const o = globalThis.crypto.getRandomValues(new Uint8Array(8));
  return [...o].map((x) => (x % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);
}

/** Une adresse https complète, sans identifiants ; sinon null. Seule porte d'un lien externe, à l'écriture comme au rendu. */
export function adresseSure(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > 1000 || !/^https:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}
/** L'adresse d'une image : déposée dans l'éditeur (/f/media/…), ou en https. */
export function imageSure(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  return IMAGE_SITE.test(v.trim()) ? v.trim() : adresseSure(v);
}

// ── Lecture d'une page reçue ────────────────────────────────────────────────────────────────────────────────
export interface Probleme { bloc: string | null; message: string }
export interface PageLue { page: Page; problemes: Probleme[] }

type Objet = Record<string, unknown>;
const objet = (v: unknown): Objet | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objet) : null);

class Lecteur {
  problemes: Probleme[] = [];
  ids = new Set<string>();
  /** Les blocs où mènent des boutons : ils peuvent être plus bas dans la page. */
  cibles: { bloc: string | null; nom: string; id: string }[] = [];
  n = 0;
  caisses = 0;
  offres = 0;
  recus = 0;
  bloc: string | null = null;
  // Un brouillon garde une adresse encore incomplète (« https://exam ») pour ne rien faire perdre à qui l'écrit.
  constructor(private brouillon: boolean) {}

  note(message: string): void { if (this.problemes.length < 50) this.problemes.push({ bloc: this.bloc, message }); }
  texte(v: unknown, max: number, nom: string): string {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string') { this.note(`${nom}: text expected.`); return ''; }
    // eslint-disable-next-line no-control-regex
    const s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    if (s.length > max) { this.note(`${nom} is too long (${max.toLocaleString('en-US')} characters at most).`); return s.slice(0, max); }
    return s;
  }
  ligne(v: unknown, max: number, nom: string): string { return this.texte(v, max, nom).replace(/\n+/g, ' '); }
  parmi<T extends string | number>(v: unknown, choix: readonly T[], defaut: T): T { return choix.includes(v as T) ? (v as T) : defaut; }
  nombre(v: unknown, min: number, max: number, defaut: number): number {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : defaut;
    return Math.min(max, Math.max(min, n));
  }
  lien(v: unknown, nom: string): string { return this.adresse(v, nom, adresseSure, 'The address must start with https://.'); }
  image(v: unknown, nom: string): string { return this.adresse(v, nom, imageSure, 'The image address must start with https://.'); }
  video(v: unknown): string {
    return this.adresse(v, 'Video', (x) => (typeof x === 'string' && lireVideo(x) ? x.trim() : null), 'Paste a YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream or Mux link, or the address of an .mp4 file.');
  }
  private adresse(v: unknown, nom: string, sure: (v: unknown) => string | null, message: string): string {
    const s = this.ligne(v, 1000, nom).trim();
    if (!s) return '';
    const ok = sure(s);
    if (ok) return ok;
    this.note(`${nom}: ${message}`);
    return this.brouillon ? s : '';
  }
  uuid(v: unknown): string { return estUuid(v) ? v.toLowerCase() : ''; }
  destination(o: Objet, nom: string): Destination {
    const action = this.parmi(o.action, ['next', 'step', 'url', 'block'] as const, 'next');
    const d: Destination = { action, step: action === 'step' ? this.uuid(o.step) : '', url: action === 'url' ? this.lien(o.url, nom) : '' };
    if (action === 'step' && !d.step) this.note(`${nom}: choose a step.`);
    if (action === 'url' && !d.url) this.note(`${nom}: add an address that starts with https://.`);
    if (action === 'block') {
      d.block = typeof o.block === 'string' && ID_BLOC.test(o.block) ? o.block : '';
      this.cibles.push({ bloc: this.bloc, nom, id: d.block });
    }
    return d;
  }
  liste(v: unknown, max: number, nom: string): unknown[] {
    if (!Array.isArray(v)) return [];
    if (v.length > max) this.note(`${nom}: ${max} at most.`);
    return v.slice(0, max);
  }
}

const ALIGN = ['left', 'center', 'right'] as const;
const TAILLES = ['sm', 'md', 'lg'] as const;

function lireChamps(l: Lecteur, v: unknown): ChampInscription[] {
  const vus = new Set<string>();
  const champs: ChampInscription[] = [];
  for (const x of l.liste(v, LIMITES.champs, 'Fields')) {
    const o = objet(x);
    const name = typeof o?.name === 'string' ? o.name : '';
    if (!o || !CHAMP.test(name)) { l.note('This field doesn’t exist.'); continue; }
    if (vus.has(name)) continue;
    vus.add(name);
    champs.push({
      name, label: l.ligne(o.label, 80, 'Field label'), required: name === 'email' ? true : o.required === true,
      country: name === 'phone' && typeof o.country === 'string' && /^[A-Z]{2}$/.test(o.country) ? o.country : '',
    });
  }
  // L'e-mail est toujours demandé : c'est lui qui reconnaît le contact.
  if (!vus.has('email')) champs.push({ name: 'email', label: 'Email', required: true, country: '' });
  return champs;
}

function lireBlocs(l: Lecteur, v: unknown, dans: 'page' | 'section' | 'columns'): Bloc[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) { l.note('The page can’t be read.'); return []; }
  const blocs: Bloc[] = [];
  for (const x of v) {
    if (++l.n > LIMITES.blocs) { l.bloc = null; l.note(`A page holds ${LIMITES.blocs} blocks at most.`); break; }
    const b = lireBloc(l, x, dans);
    if (b) blocs.push(b);
  }
  return blocs;
}

function lireBloc(l: Lecteur, v: unknown, dans: 'page' | 'section' | 'columns'): Bloc | null {
  const o = objet(v);
  const type = o?.type as TypeBloc;
  if (!o || !TYPES_BLOC.includes(type)) { l.bloc = null; l.note('This kind of block doesn’t exist.'); return null; }
  let id = typeof o.id === 'string' && ID_BLOC.test(o.id) ? o.id : idBloc();
  if (l.ids.has(id)) id = idBloc();
  l.ids.add(id);
  l.bloc = id;
  switch (type) {
    case 'heading': return { id, type, text: l.texte(o.text, LIMITES.titre, 'Heading'), level: l.parmi(o.level, [1, 2, 3] as const, 2), size: l.parmi(o.size, ['sm', 'md', 'lg', 'xl'] as const, 'lg'), align: l.parmi(o.align, ALIGN, 'left') };
    case 'text': return { id, type, md: l.texte(o.md, LIMITES.texte, 'Text'), size: l.parmi(o.size, TAILLES, 'md'), align: l.parmi(o.align, ALIGN, 'left'), muted: o.muted === true };
    case 'image': return { id, type, url: l.image(o.url, 'Image'), alt: l.ligne(o.alt, 300, 'Description'), width: l.nombre(o.width, IMAGE_MIN, 100, 100), align: l.parmi(o.align, ALIGN, 'center'), rounded: o.rounded !== false, link: l.lien(o.link, 'Image link') };
    case 'video': return { id, type, url: l.video(o.url) };
    case 'button': return { id, type, label: l.ligne(o.label, LIMITES.libelle, 'Button text'), note: l.ligne(o.note, 200, 'Text under the button'), ...l.destination(o, 'Button'), size: l.parmi(o.size, ['md', 'lg'] as const, 'lg'), full: o.full === true, align: l.parmi(o.align, ALIGN, 'left'), look: l.parmi(o.look, ['solid', 'outline'] as const, 'solid') };
    case 'optin': return { id, type, title: l.ligne(o.title, LIMITES.titre, 'Form title'), fields: lireChamps(l, o.fields), button: l.ligne(o.button, LIMITES.libelle, 'Button text'), note: l.ligne(o.note, 600, 'Text under the button'), sms_text: l.ligne(o.sms_text, 900, 'SMS agreement'), look: l.parmi(o.look, ['card', 'plain'] as const, 'card') };
    case 'checkout': if (++l.caisses > 1) { l.note('A page has one order form at most.'); return null; } return { id, type, button: l.ligne(o.button, LIMITES.libelle, 'Button text') };
    case 'offer': if (++l.offres > 1) { l.note('A page has one pair of offer buttons at most.'); return null; } return { id, type, yes: l.ligne(o.yes, LIMITES.libelle, 'Yes button'), no: l.ligne(o.no, LIMITES.libelle, 'No button') };
    case 'receipt': if (++l.recus > 1) { l.note('A page has one order summary at most.'); return null; } return { id, type };
    case 'countdown': {
      const mode = l.parmi(o.mode, ['fixed', 'visitor', 'deadline'] as const, 'visitor');
      const t = typeof o.until === 'string' && o.until ? Date.parse(o.until) : NaN;
      const until = Number.isFinite(t) ? new Date(t).toISOString() : '';
      if (mode === 'fixed' && !until) l.note('Countdown: choose the end date.');
      const end = l.parmi(o.end, ['zero', 'message', 'step'] as const, 'zero');
      const step = end === 'step' ? l.uuid(o.step) : '';
      if (end === 'step' && !step) l.note('Countdown: choose the step to open at the end.');
      return { id, type, mode, until, minutes: l.nombre(o.minutes, 1, 525_600, 60), label: l.ligne(o.label, 200, 'Text above'), end, message: l.ligne(o.message, 300, 'Message at the end'), step, align: l.parmi(o.align, ALIGN, 'center') };
    }
    case 'bullets': return { id, type, items: l.liste(o.items, LIMITES.elements, 'List').map((x) => l.ligne(x, 400, 'List item')), icon: l.parmi(o.icon, ['check', 'dot', 'number', 'cross'] as const, 'check'), size: l.parmi(o.size, TAILLES, 'md') };
    case 'testimonial': return { id, type, quote: l.texte(o.quote, 2000, 'Quote'), name: l.ligne(o.name, 100, 'Name'), role: l.ligne(o.role, 140, 'Role'), photo: l.image(o.photo, 'Photo') };
    case 'faq': return { id, type, items: l.liste(o.items, LIMITES.elements, 'Questions').map((x) => { const i = objet(x) ?? {}; return { q: l.ligne(i.q, 300, 'Question'), a: l.texte(i.a, 5000, 'Answer') }; }) };
    case 'pricing': return { id, type, plans: l.liste(o.plans, LIMITES.formules, 'Plans').map((x) => {
      const p = objet(x) ?? {};
      return {
        name: l.ligne(p.name, 80, 'Plan name'), price_id: l.uuid(p.price_id), price_text: l.ligne(p.price_text, 60, 'Price'), note: l.ligne(p.note, 200, 'Text under the price'),
        features: l.liste(p.features, 30, 'Features').map((f) => l.ligne(f, 200, 'Feature')), button: l.ligne(p.button, LIMITES.libelle, 'Button text'), featured: p.featured === true, ...l.destination(p, 'Plan button'),
      };
    }) };
    case 'columns': {
      if (dans === 'columns') { l.note('Columns can’t go inside columns.'); return null; }
      const cols = Array.isArray(o.cols) ? o.cols : [];
      if (cols.length > 3) l.note('Three columns at most.');
      const lues = cols.slice(0, 3).map((c) => lireBlocs(l, c, 'columns'));
      while (lues.length < 2) lues.push([]);
      return { id, type, cols: lues, ratio: l.parmi(o.ratio, ['1-1', '2-1', '1-2'] as const, '1-1'), valign: l.parmi(o.valign, ['top', 'center'] as const, 'top') };
    }
    case 'divider': return { id, type };
    case 'spacer': return { id, type, height: l.nombre(o.height, 4, 240, 32) };
    case 'section': {
      if (dans !== 'page') { l.note('A section can’t go inside another block.'); return null; }
      const background = estCouleur(o.background) ? o.background.toLowerCase() : '';
      if (o.background && !background) l.note('Background: choose a color.');
      return { id, type, background, padding: l.parmi(o.padding, ['none', 'sm', 'md', 'lg'] as const, 'md'), width: l.parmi(o.width, ['page', 'narrow', 'normal', 'wide'] as const, 'page'), blocks: lireBlocs(l, o.blocks, 'section') };
    }
  }
}

function lireStyle(v: unknown): StylePage {
  const o = objet(v) ?? {};
  const l = new Lecteur(false);
  return {
    accent: estCouleur(o.accent) ? o.accent.toLowerCase() : STYLE_DEFAUT.accent,
    background: estCouleur(o.background) ? o.background.toLowerCase() : STYLE_DEFAUT.background,
    font: l.parmi(o.font, ['system', 'serif', 'rounded'] as const, STYLE_DEFAUT.font),
    radius: l.parmi(o.radius, ['none', 'medium', 'large'] as const, STYLE_DEFAUT.radius),
    width: l.parmi(o.width, ['narrow', 'normal', 'wide'] as const, STYLE_DEFAUT.width),
  };
}

/** Rebâtit une page reçue, dans ses bornes, avec la liste de ce qui ne va pas. `brouillon` garde les adresses incomplètes. */
export function lirePage(brut: unknown, opts: { brouillon?: boolean } = {}): PageLue {
  const o = objet(brut);
  if (!o) return { page: pageVide(), problemes: [{ bloc: null, message: 'The page can’t be read.' }] };
  let poids = 0;
  try { poids = JSON.stringify(o).length; } catch { poids = Infinity; }
  if (poids > LIMITES.octets) return { page: pageVide(), problemes: [{ bloc: null, message: 'This page is too large.' }] };
  const l = new Lecteur(opts.brouillon === true);
  const blocks = lireBlocs(l, o.blocks, 'page');
  for (const c of l.cibles) if (!l.ids.has(c.id)) l.problemes.push({ bloc: c.bloc, message: `${c.nom}: choose which part of the page it goes to.` });
  return { page: { blocks, style: lireStyle(o.style) }, problemes: l.problemes };
}

export type PageVerifiee = { ok: true; page: Page } | { ok: false; erreur: string; bloc: string | null };

/** La page à mettre en ligne : refusée au premier problème, avec la phrase à montrer. */
export function verifierPage(brut: unknown): PageVerifiee {
  const { page, problemes } = lirePage(brut);
  return problemes.length ? { ok: false, erreur: problemes[0].message, bloc: problemes[0].bloc } : { ok: true, page };
}

/** La page gardée en base, pour le rendu : jamais d'erreur, au pire un bloc de moins. */
export const pagePourRendu = (brut: unknown): Page => lirePage(brut).page;

// ── Parcours des blocs ──────────────────────────────────────────────────────────────────────────────────────
export function* tousLesBlocs(blocs: Bloc[]): Generator<Bloc> {
  for (const b of blocs) {
    yield b;
    if (b.type === 'section') yield* tousLesBlocs(b.blocks);
    if (b.type === 'columns') for (const c of b.cols) yield* tousLesBlocs(c);
  }
}
export function trouverBloc(page: Page, id: string): Bloc | null {
  for (const b of tousLesBlocs(page.blocks)) if (b.id === id) return b;
  return null;
}
export const contient = (page: Page, type: TypeBloc): boolean => [...tousLesBlocs(page.blocks)].some((b) => b.type === type);

// ── Personnalisation : {{first_name|there}} ─────────────────────────────────────────────────────────────────
export type Variables = Record<string, string>;
const VARIABLE = /\{\{\s*([a-z][a-z0-9_]{0,39})\s*(?:\|([^{}|]{0,80}))?\}\}/gi;
const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const valeur = (v: Variables, nom: string) => (Object.prototype.hasOwnProperty.call(v, nom.toLowerCase()) ? v[nom.toLowerCase()].trim() : '');

/** Dans un texte que React échappera. */
export function personnaliser(s: string, v: Variables): string {
  return s.replace(VARIABLE, (_, nom: string, defaut?: string) => valeur(v, nom) || (defaut ?? '').trim());
}
/** Dans du HTML déjà produit (markdownVersHtml) : la valeur est échappée, le mot de repli l'est déjà. */
export function personnaliserHtml(html: string, v: Variables): string {
  return html.replace(VARIABLE, (_, nom: string, defaut?: string) => echapper(valeur(v, nom)) || (defaut ?? '').trim());
}

// ── Couleurs ────────────────────────────────────────────────────────────────────────────────────────────────
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contraste = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** Un fond est sombre quand le texte blanc s'y lit mieux que le texte noir. */
export const estSombre = (hex: string): boolean => contraste(luminance(hex), 1) > contraste(luminance(hex), 0.012);
/** La couleur du texte posé sur un bouton de cette couleur. */
export const encreSur = (hex: string): string => (contraste(luminance(hex), 1) >= 3 ? '#ffffff' : '#111111');
/**
 * L'accent se confond avec le fond (un bouton noir dans une section noire) : le bouton prend alors la couleur du texte.
 * Un jaune ou un turquoise vif, aussi clair que le blanc, s'en détache par sa couleur.
 */
export const seConfond = (accent: string, fond: string): boolean => contraste(luminance(accent), luminance(fond)) < 1.6
  && Math.hypot(...[1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) - parseInt(fond.slice(i, i + 2), 16))) < 120;

// ── Les parties d'une page ──────────────────────────────────────────────────────────────────────────────────
function motsDe(b: Bloc): string {
  switch (b.type) {
    case 'heading': return b.text;
    case 'text': return b.md.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>~|\\]/g, '');
    case 'bullets': return b.items[0] ?? '';
    case 'faq': return b.items[0]?.q ?? '';
    case 'optin': return b.title || b.button;
    case 'checkout': case 'button': return b.type === 'button' ? b.label : b.button;
    case 'pricing': return b.plans.map((p) => p.name).join(', ');
    case 'testimonial': return b.quote;
    default: return '';
  }
}
/** Où un bouton peut descendre dans sa page : ses blocs dans l'ordre, ses formulaires où qu'ils soient, et ce que vise déjà un bouton. */
export function partiesDe(page: Page): { id: string; nom: string }[] {
  const tous = [...tousLesBlocs(page.blocks)], racine = new Set(page.blocks.map((b) => b.id));
  const vises = new Set(tous.flatMap((b) => (b.type === 'button' ? [b.block] : b.type === 'pricing' ? b.plans.map((p) => p.block) : [])));
  return tous.filter((b) => (racine.has(b.id) && b.type !== 'divider' && b.type !== 'spacer') || ['optin', 'checkout', 'pricing'].includes(b.type) || vises.has(b.id)).map((b) => {
    const mots = [...tousLesBlocs([b])].map((x) => motsDe(x).replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
    return { id: b.id, nom: `${NOMS_BLOC[b.type]}${mots ? ` · ${mots.length > 40 ? `${mots.slice(0, 39).trimEnd()}…` : mots}` : ''}` };
  });
}

// ── Blocs neufs ─────────────────────────────────────────────────────────────────────────────────────────────
export const NOMS_BLOC: Record<TypeBloc, string> = {
  heading: 'Heading', text: 'Text', image: 'Image', video: 'Video', button: 'Button', optin: 'Sign-up form', checkout: 'Order form', offer: 'Offer buttons', receipt: 'Order summary',
  countdown: 'Countdown', bullets: 'List', testimonial: 'Testimonial', faq: 'Questions', pricing: 'Pricing', columns: 'Columns', divider: 'Divider', spacer: 'Space', section: 'Section',
};
export const TEXTE_SMS = 'I agree to receive marketing text messages at the number provided. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Agreement is not a condition of purchase.';
export const NOTE_INSCRIPTION = 'By signing up, you agree to receive our emails. You can unsubscribe at any time.';

export const champEmail = (): ChampInscription => ({ name: 'email', label: 'Email', required: true, country: '' });
export const formuleVide = (): Formule => ({ name: 'Plan', price_id: '', price_text: '', note: '', features: [], button: 'Choose this plan', featured: false, action: 'next', step: '', url: '' });

export function nouveauBloc(type: TypeBloc): Bloc {
  const id = idBloc();
  switch (type) {
    case 'heading': return { id, type, text: 'Your heading', level: 2, size: 'lg', align: 'left' };
    case 'text': return { id, type, md: 'Your text.', size: 'md', align: 'left', muted: false };
    case 'image': return { id, type, url: '', alt: '', width: 100, align: 'center', rounded: true, link: '' };
    case 'video': return { id, type, url: '' };
    case 'button': return { id, type, label: 'Continue', note: '', action: 'next', step: '', url: '', size: 'lg', full: false, align: 'left', look: 'solid' };
    case 'optin': return { id, type, title: '', fields: [{ name: 'first_name', label: 'First name', required: false, country: '' }, champEmail()], button: 'Sign up', note: NOTE_INSCRIPTION, sms_text: TEXTE_SMS, look: 'card' };
    case 'checkout': return { id, type, button: 'Complete my order' };
    case 'offer': return { id, type, yes: 'Yes, add this to my order', no: 'No thanks' };
    case 'receipt': return { id, type };
    case 'countdown': return { id, type, mode: 'visitor', until: '', minutes: 60 * 24, label: 'This offer ends in', end: 'zero', message: '', step: '', align: 'center' };
    case 'bullets': return { id, type, items: ['First point', 'Second point', 'Third point'], icon: 'check', size: 'md' };
    case 'testimonial': return { id, type, quote: '', name: '', role: '', photo: '' };
    case 'faq': return { id, type, items: [{ q: 'Your question?', a: 'Your answer.' }] };
    case 'pricing': return { id, type, plans: [formuleVide()] };
    case 'columns': return { id, type, cols: [[], []], ratio: '1-1', valign: 'top' };
    case 'divider': return { id, type };
    case 'spacer': return { id, type, height: 32 };
    case 'section': return { id, type, background: '#f5f5f7', padding: 'md', width: 'page', blocks: [] };
  }
}
