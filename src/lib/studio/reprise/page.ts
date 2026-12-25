// Une page publiée chez systeme.io, vers les blocs d'une page de tunnel. L'API ne rend pas le contenu d'une page ; la page
// publique, elle, le porte en entier dans son HTML, sous la forme d'un arbre d'éléments. On en reprend les sections avec
// leur largeur et leur fond, les textes, les titres, les listes, les images, les vidéos, les boutons, les formulaires, les
// questions et les colonnes ; les polices, les couleurs des textes et les animations suivent notre style.
//
// Aucune lecture ici (ni base, ni réseau) : les images et les liens gardent leur adresse d'origine, que l'écriture
// remplace ensuite (ecriture-tunnels.ts). Ce qui ne se traduit pas est noté, jamais passé sous silence.
import { markdownVersHtml } from '../../markdown';
import { lireVideo } from '../../video';
import {
  adresseSure, ancreDe, idBloc, IMAGE_MIN, lirePage, LIMITES, STYLE_DEFAUT, tousLesBlocs,
  type Alignement, type Bloc, type BlocBouton, type BlocColonnes, type BlocInscription, type BlocSection, type BlocTitre, type ChampInscription, type StylePage, type Taille,
} from '../tunnels/pages';
import type { Genre } from '../tunnels/modeles';
import { raccrocher } from './ancres';
import { estObj, ident, objets, texte, type Obj } from './api';
import { adresseEntiere, decoder, htmlVersMarkdown, texteDe } from './html';
import { Carnet, type Note } from './phrases';

// ── L'état de la page ───────────────────────────────────────────────────────────────────────────────────────
const MARQUE = 'window.__PRELOADED_STATE__';

/** L'arbre d'une page publique, ou null : page absente, protégée, ou qui n'est pas de chez systeme.io. */
export function etatDeLaPage(html: string): Obj | null {
  const i = html.indexOf(MARQUE);
  const debut = i < 0 ? -1 : html.indexOf('{', i), fin = debut < 0 ? -1 : html.indexOf('</script', debut);
  if (fin < 0) return null;
  // Du JSON écrit pour un script, qui échappe plus de signes que JSON n'en connaît : « < » y est \x3c, une apostrophe \'.
  const json = html.slice(debut, fin).trim().replace(/;\s*$/, '').replace(/\\(?:x([0-9a-fA-F]{2})|([^]))/g, (tout, h?: string, c?: string) => (h ? `\\u00${h}` : /["\\/bfnrtu]/.test(c!) ? tout : c!));
  try {
    const o = JSON.parse(json) as unknown;
    // Une adresse sans page répond quand même : « not_found », ou « WebsiteNotFound » là où vit aussi un site web.
    return estObj(o) && estObj(o.page) && estObj(o.page.entities) && !/not_?found/i.test(String(o.page.type)) ? o : null;
  } catch {
    return null;
  }
}

// Tous leurs scripts la portent, sauf celui d'un formulaire fait pour un autre site, qui parle à la page autour de lui.
const LEUR_SCRIPT = 'data-cookieconsent="ignore"';
/** Le vendeur a-t-il posé un script à lui en haut ou en bas de sa page, comme un code de suivi ? L'arbre n'en dit rien, à la
 *  différence d'un code posé au milieu, qui est un de ses éléments. */
export function codeAjoute(html: string): boolean {
  const corps = html.indexOf('<body'), autour = html.slice(0, Math.max(0, corps)) + html.slice(Math.max(corps, html.lastIndexOf(LEUR_SCRIPT)));
  return [...autour.matchAll(/<script\b([^>]{0,2000})>([^<]{0,200})/gi)].some(([, reglages, debut]) => !reglages.includes(LEUR_SCRIPT) && !debut.includes('window.parent.postMessage'));
}

// ── Couleurs et tailles ─────────────────────────────────────────────────────────────────────────────────────
/** « rgba(0, 0, 0, 0.8) » posé sur un fond : la couleur qu'on voit, la première pour un dégradé. null : transparente ou illisible. */
export function couleurVue(v: unknown, fond = '#ffffff'): string | null {
  if (typeof v !== 'string') return null;
  if (/gradient\(/i.test(v)) return couleurVue(/rgba?\([^()]{1,60}\)|#[0-9a-f]{6}\b/i.exec(v.slice(0, 1000))?.[0], fond);
  const hexa = /^#([0-9a-f]{6})$/i.exec(v.trim());
  if (hexa) return `#${hexa[1].toLowerCase()}`;
  const m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(v.trim());
  if (!m) return null;
  const a = m[4] === undefined ? 1 : Math.min(1, Number(m[4]));
  if (!(a >= 0.08)) return null;
  const dessous = [1, 3, 5].map((i) => parseInt(fond.slice(i, i + 2), 16));
  return `#${[m[1], m[2], m[3]].map((x, i) => Math.round(Math.min(255, Number(x)) * a + dessous[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}

const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+(\.\d+)?(px|%)?$/.test(v.trim()) ? parseFloat(v) : null);
// Sans réglage, un titre, un texte, une image et un bouton sont centrés chez eux.
const alignDe = (v: unknown): Alignement => (v === 'right' || v === 'flex-end' ? 'right' : v === undefined || v === null || v === '' || v === 'center' ? 'center' : 'left');
/** La place prise autour d'un élément, en pixels : cotes(e, 'Left', 'Right'). */
const cotes = (e: Obj, ...noms: string[]): number => ['padding', 'margin'].reduce((t, k) => { const o = e[k]; return estObj(o) ? t + noms.reduce((s, n) => s + Math.max(0, nombre(o[`${k}${n}`]) ?? 0), 0) : t; }, 0);
const premierDe = <T>(m: Map<T, number>): T | null => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const compter = <T>(m: Map<T, number>, cle: T, n = 1): void => { m.set(cle, (m.get(cle) ?? 0) + n); };
// « /conditions » ou « conditions » : une page du même site. Ni « exemple.com », ni une adresse e-mail, ni un numéro.
const DU_SITE = /^(?:\/(?!\/)|\?|(?=[^/?#]*[a-z])[^\s:#?/.@]+(?:[/?#]|$))\S*$/i;
const enPlace = (v: unknown): boolean => typeof v === 'string' && /^%[A-Z0-9_]+%$/.test(v.trim()); // une valeur que leur serveur remplit

const SERIF = /georgia|times|garamond|playfair|merriweather|lora|serif$|baskerville|crimson|cormorant|bitter|slab|bodoni|caslon|didot|libre|spectral|cinzel|abril/i;
const RONDE = /nunito|quicksand|varela round|rounded|comfortaa|fredoka|baloo|dosis/i;

// ── Largeurs ────────────────────────────────────────────────────────────────────────────────────────────────
// En pixels, sur un ordinateur. Chez eux : celle du contenu d'une section, selon son réglage (mesurée sur leurs pages).
const LA_BAS: Record<string, number> = { fullPage: 1440, wide: 1120, medium: 960, small: 720, extraSmall: 550 }, ECRAN = 1440;
// Ici : les trois largeurs d'une page, et l'espace entre ses colonnes (components/studio/tunnels/page.css).
const ICI = { narrow: 600, normal: 800, wide: 1120 } as const, ENTRE_DEUX = 40, ENTRE_TROIS = 28;
type Largeur = keyof typeof ICI;
/** La plus proche des nôtres. Entre les deux grandes, des colonnes demandent de la place, un texte seul se lit mieux étroit. */
const largeurPour = (px: number, cote: boolean): Largeur => (px < 700 ? 'narrow' : px < (cote ? 880 : 1000) ? 'normal' : 'wide');

function colonnesEnPixels(b: BlocColonnes, ici: number): number[] {
  if (b.cols.length > 2) return b.cols.map(() => (ici - ENTRE_TROIS * (b.cols.length - 1)) / b.cols.length);
  const [x, y] = b.ratio === '2-1' ? [2, 1] : b.ratio === '1-2' ? [1, 2] : [1, 1];
  return [x, y].map((n) => ((ici - ENTRE_DEUX) * n) / (x + y));
}
/** Une image a sa largeur en pixels chez eux, en part de sa colonne ici : la part se compte une fois la page montée. */
function ajuster(blocs: Bloc[], ici: number, page: Largeur, pixels: Map<string, number>): void {
  for (const b of blocs) {
    if (b.type === 'section') ajuster(b.blocks, ICI[b.width === 'page' ? page : b.width], page, pixels);
    else if (b.type === 'columns') { const l = colonnesEnPixels(b, ici); b.cols.forEach((c, i) => ajuster(c, l[i], page, pixels)); }
    else if (b.type === 'image') { const part = Math.round(((pixels.get(b.id) ?? ici) / ici) * 100); b.width = part >= 90 ? 100 : Math.max(IMAGE_MIN, part); }
  }
}

// ── Les champs d'un formulaire ──────────────────────────────────────────────────────────────────────────────
export const CHAMPS_DE_BASE: Record<string, string> = { email: 'email', first_name: 'first_name', surname: 'last_name', last_name: 'last_name', phone_number: 'phone' };
// Ce qu'un bon de commande demande de lui-même.
const CHAMPS_DE_COMMANDE = new Set(['email', 'first_name', 'surname', 'last_name', 'country', 'postcode', 'city', 'state', 'street_address', 'address']);
const LIBELLES: Record<string, string> = { email: 'Email', first_name: 'First name', last_name: 'Last name', phone: 'Phone' };

// Les pièces d'un bon de commande que le nôtre porte déjà.
const DANS_LA_CAISSE = new Set(['CustomerType', 'PaymentMethod', 'OfferPrice', 'Product', 'Coupon', 'ShippingFees', 'PaymentForm', 'OfferPrices', 'ShippingAddress', 'TaxNumber']);
// Une simple enveloppe : ce qu'elle contient dit tout. Un autre élément qui en contient se signale aussi, puisqu'il se perd.
const ENVELOPPES = new Set(['InlineBody', 'RemotePopupBody', 'BookingCalendarForm']);
// Les pièces d'un formulaire d'un seul tenant, sous le nom qu'elles ont quand elles sont posées sur la page.
const PIECES: Record<string, string> = { field: 'Field', checkbox: 'Checkbox', dropdown: 'DropdownField', text_area: 'TextArea', recaptcha: 'Recaptcha' };

export interface ContextePage {
  genre: Genre;
  /** Le nom de nos champs personnalisés, par identifiant de champ chez systeme.io : custom:<clé>. */
  champs: Map<string, string>;
  /** Les champs personnels d'un texte, dans notre écriture. */
  personnel: (t: string) => string;
  /** Cette adresse est-elle celle d'une autre page du même tunnel ? */
  duTunnel?: (u: string) => boolean;
  /** L'adresse de la page, d'où partent ses liens sans nom de site. */
  adresse?: string;
}
export interface ReglagesPage { seo_title?: string; seo_description?: string; indexable: boolean; after_optin?: 'next' | 'url' | 'message'; redirect_url?: string; message?: string; double_optin?: boolean }
/** L'option proposée sur un bon de commande, telle que sa page la présente ; `offre` : son identifiant là-bas. */
export interface OptionLue { offre: string | null; titre: string; texte: string; image: string | null }
export interface PageTraduite {
  blocks: Bloc[]; style: StylePage; reglages: ReglagesPage; option: OptionLue | null; notes: Note[];
  /** Les prix d'un bon de commande, par leur identifiant là-bas, et celui de chaque offre en option. */
  prix: string[]; prixOptions: Map<string, string>;
}

/** Dans une colonne ou non, et la largeur de l'endroit chez eux, en pixels. */
type Ou = { colonnes: boolean; largeur: number };
// Ce qui ne se voit que rempli. Tout le reste se voit toujours : un compte à rebours, un calendrier, un formulaire de contact.
const A_REMPLIR = new Set(['Body', 'Section', 'Row', 'Column', 'ContentBox', 'Popup', 'Carousel', 'CarouselItem', 'Faq', 'FaqItem', 'Text', 'Headline', 'BulletList', 'Image', 'Video', 'Button', 'Badge', 'Menu', 'Checkbox', 'HorizontalLine', 'RawHtml', 'Recaptcha', 'OptInRecaptcha', 'ContactUsRecaptcha']);
// Une vraie page a quelques centaines d'éléments, sur une douzaine d'étages. Au-delà, son arbre tourne en rond.
const ELEMENTS_MAX = 5000, ETAGES_MAX = 60, TEXTE_MAX = 200_000, CODE_MAX = 50_000;

// Une page faite il y a longtemps garde des éléments d'un format d'avant, « FORM_INPUT » ou « BUTTON », aux réglages rangés à part.
function auGoutDuJour(v: unknown): unknown {
  if (!estObj(v) || typeof v.type !== 'string') return v;
  let e = v;
  if (/^[A-Z]+(?:_[A-Z]+)*$/.test(v.type) && estObj(v.options)) {
    const styles = estObj(v.styles) ? v.styles : {};
    e = { ...styles, textFontSize: styles.fontSize, ...v.options, ...v, type: v.type === 'FORM_INPUT' ? 'Field' : v.type.toLowerCase().replace(/(?:^|_)([a-z])/g, (_, c: string) => c.toUpperCase()) };
  }
  // Les mots d'un élément sont dans « content » et, à défaut, dans « html ».
  return e.type !== 'RawHtml' && !texte(e.content) && texte(e.html) ? { ...e, content: e.html } : e;
}

class Traducteur {
  carnet = new Carnet();
  entites: Obj;
  fichiers: Obj;
  champs: ChampInscription[] = [];
  /** Ce que disaient les cases à cocher : les mots, et les mêmes avec leurs liens. */
  accords: { mots: string; md: string }[] = [];
  suite: Pick<ReglagesPage, 'after_optin' | 'redirect_url' | 'message'> | null = null;
  caisse = false;
  offre = false;
  recu = false;
  option: OptionLue | null = null;
  /** Les fenêtres déjà dans la page ; celles qu'un bouton ouvre, avec son nom ; et l'élément qui donne sa place à chacune. */
  popups = new Set<string>();
  ouvertes = new Map<string, string>();
  private places = new Map<string, Obj>();
  boutons = new Map<string, number>();
  polices = new Map<string, number>();
  /** Ce que chaque élément est devenu. */
  private sorties = new Map<Obj, Bloc[]>();
  /** La largeur de chaque image chez eux, par bloc. */
  pixels = new Map<string, number>();
  fond = '#ffffff';
  largeur: Largeur = 'normal';
  /** La taille d'un texte sans réglage, et celle du texte courant de la page. */
  private defaut = 16;
  private courant = 16;
  private pleins = new Map<Obj, boolean>();
  private vus = 0;
  private coupee = false;
  private etage = 0;
  private mesures = 0;

  constructor(etat: Obj, private ctx: ContextePage) {
    const page = etat.page as Obj;
    this.entites = Object.fromEntries(Object.entries(page.entities as Obj).map(([id, e]) => [id, auGoutDuJour(e)]));
    this.fichiers = estObj(etat.files) ? etat.files : {};
    this.defaut = (estObj(page.globalSettings) ? nombre(page.globalSettings.textFontSize) : null) ?? 16;
    const tailles = new Map<number, number>();
    for (const e of Object.values(this.entites)) if (estObj(e) && (e.type === 'Text' || e.type === 'BulletList') && typeof e.content === 'string') compter(tailles, nombre(e.fontSize) ?? this.defaut, e.content.replace(/<[^<>]*>/g, '').length);
    this.courant = premierDe(tailles) ?? this.defaut;
  }

  un(id: unknown): Obj | null {
    const e = typeof id === 'string' && Object.prototype.hasOwnProperty.call(this.entites, id) ? this.entites[id] : null;
    return estObj(e) ? e : null;
  }
  /** Tout ce qu'il porte, sur un ordinateur et sur un téléphone. */
  private dedans(e: Obj): Obj[] { return (Array.isArray(e.childIds) ? e.childIds : []).map((id) => this.un(id)).filter((x): x is Obj => x !== null); }
  private auTelephone(e: Obj): Obj[] { return this.dedans(e).filter((x) => estObj(x.appearance) && x.appearance.desktop === false && x.appearance.mobile !== false && this.porteQuelqueChose(x)); }
  // Ce qui n'est montré que sur un téléphone double presque toujours ce qui est montré sur un ordinateur : on le laisse.
  // Sauf l'image d'une colonne vide sur un ordinateur, où le fond de la section en tenait lieu : elle prend la place.
  private visibles(e: Obj): Obj[] {
    const ici = this.dedans(e).filter((x) => !estObj(x.appearance) || x.appearance.desktop !== false);
    if (e.type !== 'Column' || ici.some((x) => x.type === 'HorizontalLine' || this.porteQuelqueChose(x))) return ici;
    return this.auTelephone(e).filter((x) => x.type === 'Image');
  }
  enfants(e: Obj): Obj[] {
    const ici = this.visibles(e);
    for (const x of this.auTelephone(e)) if (!ici.includes(x)) this.carnet.noter('page_mobile');
    return ici;
  }
  porteQuelqueChose(e: Obj, etage = 0): boolean {
    const deja = this.pleins.get(e);
    if (deja !== undefined || etage > ETAGES_MAX) return deja === true;
    this.pleins.set(e, false); // le temps de regarder dedans : un arbre peut tourner en rond
    const oui = !A_REMPLIR.has(String(e.type)) || this.titreDe(e) !== null || (typeof e.content === 'string' && Boolean(texteDe(e.content.slice(0, TEXTE_MAX)))) || (e.type === 'RawHtml' && texte(e.html) !== null)
      || Boolean(ident(e.fileId) ?? texte(e.text) ?? texte(e.url) ?? texte(e.externalUrl)) || objets(e.menuItems).length > 0 || this.imageDeFond(e) !== null
      || this.dedans(e).some((x) => this.porteQuelqueChose(x, etage + 1));
    this.pleins.set(e, oui);
    return oui;
  }

  /** Le titre d'une question, ou celui d'une boîte quand elle le montre. */
  private titreDe(e: Obj): string | null { return texte(e.type === 'FaqItem' ? e.title : e.type === 'ContentBox' && estObj(e.header) && e.header.visibility !== false ? e.header.title : null); }

  // La place que le contenu prend vraiment, et s'il s'y tient côte à côte. Des colonnes vides servent souvent de marges
  // (1, 10 et 1 sur 12), et une image seule n'a que sa propre largeur.
  private place(e: Obj, la: number, etage = 0): { px: number; cote: boolean } {
    if (etage > ETAGES_MAX || ++this.mesures > ELEMENTS_MAX * 4) return { px: la, cote: false };
    const large = Math.max(0, la - cotes(e, 'Left', 'Right'));
    if (e.type === 'Row') {
      const pleines: { c: Obj; de: number; part: number }[] = [];
      let de = 0;
      for (const c of this.visibles(e)) { const part = partDe(c); if (this.imageDeFond(c) || this.visibles(c).some((x) => this.porteQuelqueChose(x))) pleines.push({ c, de, part }); de += part; }
      if (!pleines.length) return { px: this.imageDeFond(e) ? large : 0, cote: false };
      if (pleines.length === 1) return this.place(pleines[0].c, (large * pleines[0].part) / 12, etage + 1);
      const fin = pleines[pleines.length - 1];
      return { px: (large * Math.min(12, fin.de + fin.part - pleines[0].de)) / 12, cote: true };
    }
    if (e.type === 'Image') return { px: Math.min(nombre(e.width) ?? la, la), cote: false };
    const enfants = this.visibles(e).filter((x) => this.porteQuelqueChose(x));
    if (!enfants.length) return { px: la, cote: false };
    return enfants.map((x) => this.place(x, large, etage + 1)).reduce((a, b) => ({ px: Math.max(a.px, b.px), cote: a.cote || b.cote }));
  }
  /** La largeur du contenu d'une section chez eux, puis la nôtre. */
  private contenu(e: Obj): number { return Math.min(LA_BAS[String(e.contentWidth)] ?? LA_BAS.wide, Math.max(300, ECRAN - cotes(e, 'Left', 'Right'))); }
  largeurDe(e: Obj): Largeur {
    // Ses marges sont déjà comptées par contenu().
    const { px, cote } = this.place({ ...e, padding: null, margin: null }, this.contenu(e));
    return largeurPour(px, cote);
  }
  /** La largeur de la page : celle du plus grand nombre de ses sections. */
  reglerLargeur(corps: Obj): void {
    const m = new Map<Largeur, number>();
    for (const e of this.visibles(corps)) if (e.type === 'Section' && this.porteQuelqueChose(e)) compter(m, this.largeurDe(e));
    this.largeur = premierDe(m) ?? 'normal';
  }

  /** Un élément et tout ce qu'il montre, chacun une fois, dans l'ordre de la page. */
  private tout(e: Obj): Obj[] {
    const vus = new Set<Obj>(), pile = [e];
    while (pile.length && vus.size < ELEMENTS_MAX) {
      const x = pile.pop()!;
      if (vus.has(x)) continue;
      vus.add(x);
      pile.push(...this.visibles(x).reverse());
    }
    return [...vus];
  }
  /** Ce qu'une fenêtre contient prend la place du premier élément qui l'ouvre. Pas celle d'un bouton posé en haut de la page,
   *  à côté du logo ou du menu : le formulaire passerait avant tout le reste. */
  placerFenetres(corps: Obj): void {
    const rangees = this.visibles(corps).flatMap((s) => (s.type === 'Section' ? this.visibles(s) : [s]));
    rangees.forEach((rang, i) => {
      const enTete = this.tout(rang).some((x) => x.type === 'Menu' || (i === 0 && x.type === 'Image'));
      for (const colonne of rang.type === 'Row' ? this.visibles(rang) : [rang]) {
        const dedans = this.tout(colonne);
        if (enTete && !dedans.some((x) => x.type === 'Headline' || x.type === 'Text' || x.type === 'BulletList')) continue;
        for (const x of dedans) { const id = fenetreDe(x); if (id && this.un(id) && !this.places.has(id)) this.places.set(id, x); }
      }
    });
  }

  fichier(id: unknown): string | null {
    const cle = ident(id);
    const f = cle && Object.prototype.hasOwnProperty.call(this.fichiers, cle) ? this.fichiers[cle] : null;
    return estObj(f) ? adresseSure(f.path) ?? adresseSure(f.url) : null;
  }
  // Une image de fond n'existe pas ici.
  imageDeFond(e: Obj): string | null {
    return this.fichier(e.backgroundFileId) ?? (texte(e.backgroundExternalUrl) ? this.lien(e.backgroundExternalUrl) : null);
  }
  // Une boîte vide avec une image de fond est une illustration : elle devient une image. Sous un contenu, ou dans une frise
  // qui n'en montre qu'une tranche, l'image est notée.
  avecFond(e: Obj, blocs: Bloc[], ou: Ou): Bloc[] {
    const url = this.imageDeFond(e);
    if (!url) return blocs;
    if (blocs.length || this.frise(e, ou.largeur)) { this.carnet.noter('fond_image'); return blocs; }
    const id = idBloc();
    this.pixels.set(id, ou.largeur);
    return [{ id, type: 'image', url, alt: '', width: 100, align: 'center', rounded: false, link: '' }];
  }
  /** Vide, une section ou une rangée n'a que la hauteur de ses marges. Une colonne, elle, suit sa voisine. */
  private frise(e: Obj, large: number): boolean {
    const haut = (x: Obj, reste: number): number => {
      const dedans = reste ? this.visibles(x).map((y) => haut(y, reste - 1)) : [];
      return cotes(x, 'Top', 'Bottom') + (x.type === 'Row' ? Math.max(0, ...dedans) : dedans.reduce((a, b) => a + b, 0));
    };
    return (e.type === 'Section' || e.type === 'Row') && haut(e, 3) * 8 < large;
  }
  // Un lien de la page : https, sinon rien. « http:// » passe en https, et « /conditions » part du site de la page.
  lien(v: unknown): string | null {
    const s = texte(v), ici = this.ctx.adresse;
    if (!s || enPlace(s)) return null;
    const entiere = ici && DU_SITE.test(s) && URL.canParse(s, ici) ? new URL(s, ici).toString() : adresseEntiere(s);
    if (/^(mailto|tel):/i.test(entiere)) return entiere;
    if (/^http:\/\//i.test(s)) this.carnet.noter('lien_http');
    return adresseSure(entiere);
  }
  markdown(html: string): string {
    const image = (u: string) => { const l = this.lien(u); if (!l) this.carnet.noter('image_absente'); return l; };
    return htmlVersMarkdown(html, { lien: (u) => this.lienDuTexte(u), image, champs: this.ctx.personnel, titreMin: 2, tableaux: true });
  }
  /** « #section-12 », ou l'adresse de la page suivie de la même chose : le nom de l'élément visé, s'il existe. */
  private cible(v: unknown): string | null {
    const [avant, nom] = (texte(v) ?? '').split('#'), ici = this.ctx.adresse;
    if (!nom || !/^[\w-]{1,80}$/.test(nom) || !this.nomme(nom)) return null;
    if (!avant) return nom;
    const nue = (u: string) => { const x = new URL(u, ici); return `${x.host}${x.pathname.replace(/\/+$/, '')}`; };
    return ici && URL.canParse(avant, ici) && nue(avant) === nue(ici) ? nom : null;
  }
  private nomme(nom: string): Obj | null { return Object.values(this.entites).find((x): x is Obj => estObj(x) && x.htmlAttrId === nom) ?? this.un(nom); }
  /** Les boutons et les liens qui descendent dans la page mènent au bloc que l'élément visé est devenu, sinon à ce qui l'entourait. */
  raccrocher(blocs: Bloc[]): Bloc[] {
    const restent = new Set([...tousLesBlocs(blocs)].map((b) => b.id));
    return raccrocher(blocs, (nom) => {
      let e = this.nomme(nom);
      for (let n = 0; e && n < ETAGES_MAX; n++, e = this.un(e.parentId)) {
        const b = [...tousLesBlocs(this.sorties.get(e) ?? [])].find((x) => restent.has(x.id));
        if (b) return b.id;
      }
      return null;
    }, this.carnet);
  }
  // Un lien sans adresse entière ne mène nulle part ici. `dedans` : il peut descendre dans la page.
  private lienDuTexte(v: unknown, dedans = true): string | null {
    const nom = dedans ? this.cible(v) : null;
    if (nom) return `#${ancreDe(nom)}`;
    const l = this.lien(v), brut = texte(v);
    if (!l && brut && brut !== '#' && !enPlace(brut)) this.carnet.noter('lien_perdu', brut);
    return l;
  }
  /** Les mots d'un élément, sur une ligne. */
  motsDe(v: unknown): string { return typeof v === 'string' && !enPlace(v) ? this.ctx.personnel(/<[a-z/]/i.test(v) ? texteDe(v) : decoder(v)).replace(/[\s\u00a0]+/g, ' ').trim() : ''; }
  ligne(v: unknown, max: number): string { return this.tenir(this.motsDe(v), max); }
  private tenir(s: string, max: number): string { if (s.length > max) this.carnet.noter('texte_coupe', s); return s.slice(0, max); }
  police(e: Obj): void { const p = texte(e.fontFamily); if (p) compter(this.polices, p); }

  // ── Les éléments ──
  blocs(elements: Obj[], ou: Ou): Bloc[] {
    const noms = this.nomsDesChamps(elements), pris = new Set(noms.values());
    return elements.filter((e, i) => !pris.has(e) && !this.etiquette(e, elements[i + 1])).flatMap((e) => this.element(noms.has(e) ? { ...e, label: noms.get(e)!.content } : e, ou));
  }
  // Sur un bon de commande, les mots courts posés au-dessus d'un champ (« Payment method ») : le nôtre a déjà les siens.
  etiquette(e: Obj, suivant: Obj | undefined): boolean {
    return this.ctx.genre === 'checkout' && (e.type === 'Text' || e.type === 'Headline') && suivant !== undefined
      && (suivant.type === 'Field' || DANS_LA_CAISSE.has(String(suivant.type))) && texteDe(String(e.content ?? '')).length <= 40;
  }
  // Ailleurs, quelques mots posés au-dessus de chaque champ sont leurs noms : ils y vont. Au-dessus d'un seul, ils peuvent
  // dire tout autre chose (« Welcome »), sauf quand une colonne n'a rien d'autre.
  private nomsDesChamps(elements: Obj[]): Map<Obj, Obj> {
    const noms = new Map<Obj, Obj>(), champs = elements.filter((e) => e.type === 'Field');
    if (this.ctx.genre === 'checkout' || (champs.length < 2 && elements.length !== 2)) return noms;
    for (const c of champs) {
      const dessus = elements[elements.indexOf(c) - 1], mots = dessus?.type === 'Text' ? texteDe(String(dessus.content ?? '')) : '';
      if (!mots || mots.length > 40 || this.motsDe(c.label) || (nombre(dessus.fontSize) ?? this.defaut) >= 20) return new Map();
      noms.set(c, dessus);
    }
    return noms;
  }

  element(e: Obj, ou: Ou): Bloc[] {
    if (this.etage >= ETAGES_MAX || ++this.vus > ELEMENTS_MAX) {
      if (!this.coupee) this.carnet.noter('page_coupee');
      this.coupee = true;
      return [];
    }
    this.etage++;
    const sortie = this.traduire(e, ou);
    this.sorties.set(e, sortie);
    this.etage--;
    // Un élément qui attendait quelques secondes, ou la fin d'une vidéo, pour se montrer.
    if (sortie.length && e.type !== 'Popup' && (nombre(e.delay) ?? 0) > 0) this.carnet.noter('element_delai', this.motsDe(e.text));
    return sortie;
  }
  traduire(e: Obj, ou: Ou): Bloc[] {
    const type = texte(e.type) ?? '';
    const id = idBloc();
    switch (type) {
      case 'Section': return this.section(e, ou);
      case 'Row': return this.rangee(e, ou);
      case 'Column': case 'CarouselItem': return this.avecFond(e, this.blocs(this.enfants(e), { ...ou, largeur: Math.max(0, ou.largeur - cotes(e, 'Left', 'Right')) }), ou);
      case 'Carousel': { const vues = this.blocs(this.enfants(e), ou); if (vues.length > 1) this.carnet.noter('carrousel'); return vues; }
      case 'Headline': case 'Text': return this.ecrit(e, type === 'Headline');
      case 'BulletList': return this.liste(e);
      case 'Image': {
        const url = this.fichier(e.fileId) ?? this.lien(e.externalUrl) ?? this.lien(e.url);
        if (!url) { if (e.fileId || texte(e.externalUrl) || texte(e.url)) this.carnet.noter('image_absente'); return []; }
        this.pixels.set(id, Math.min(nombre(e.width) ?? ou.largeur, ou.largeur));
        // Un lien réglé puis débranché reste dans l'arbre.
        const lien = e.action === undefined || e.action === 'OpenUrl' ? adresseSure(this.lienDuTexte(e.link, false)) : null;
        const image: Bloc = { id, type: 'image', url, alt: this.ligne(e.alt, 300), width: 100, align: alignDe(e.alignSelf), rounded: false, link: lien ?? '' };
        return [image, ...this.ouvre(e, ou)];
      }
      case 'Badge': return this.court(this.ligne(e.text, 300), alignDe(e.alignSelf));
      case 'Video': {
        const url = texte(e.url) ?? this.fichier(e.fileId);
        if (!url && ident(e.fileId)) this.carnet.noter('video_absente');
        return this.video(url, id);
      }
      // Une icône qui mène quelque part laisse son lien, écrit en toutes lettres. Les autres décorent.
      case 'Icon': {
        const url = e.action === 'OpenUrl' ? this.lienDuTexte(e.link) : null, nom = nomDuLien(url ?? '');
        if (url && nom) { this.carnet.noter('icone_lien'); return this.enTexte(`[${enMd(nom)}](${url})`, 'sm', alignDe(e.alignSelf)); }
        const dedans = this.ouvre(e, ou);
        if (!dedans.length) this.carnet.noter('element', 'icon');
        return dedans;
      }
      case 'Audio': this.carnet.noter('audio', this.fichier(e.fileId) ?? this.lien(e.url) ?? undefined); return [];
      // Leurs questions se posent une à une. Ensuite, le sondage ouvre une fenêtre, sinon une page, sinon ce qu'il contient.
      case 'Survey': {
        const questions = objets(e.questions).map((q) => this.motsDe(q.title)).filter(Boolean);
        for (const q of questions.length ? questions : [undefined]) this.carnet.noter('sondage', q);
        if (fenetreDe(e)) return this.ouvre(e, ou);
        return texte(e.redirectUrl) ? this.bouton({ action: 'openUrl', linkUrl: e.redirectUrl, alignSelf: 'center' }, ou) : this.blocs(this.enfants(e), ou);
      }
      case 'Button': return this.bouton(e, ou);
      case 'OptInForm': return this.formulaireEntier(e, ou);
      case 'Field': return this.champ(e);
      case 'Checkbox': case 'WaiverCheckbox': {
        const html = String(e.content ?? '').slice(0, TEXTE_MAX), mots = texteDe(html);
        if (mots) { this.accords.push({ mots, md: this.markdown(html) }); this.carnet.noter('case_a_cocher'); }
        return [];
      }
      case 'PaymentButton': return this.bonDeCommande(this.ligne(e.text, LIMITES.libelle), this.ligne(e.subText, 300));
      // Un bon de commande en deux temps : le nôtre prend la place du second bouton, ce que les deux temps disaient reste au-dessus.
      case 'TwoStepPaymentForm': {
        const temps = this.enfants(e), fin = temps[temps.length - 1];
        return [...temps.flatMap((x) => this.blocs(this.enfants(x), ou)), ...this.bonDeCommande(this.ligne(fin?.buttonText, LIMITES.libelle), this.ligne(fin?.buttonSubText, 300), this.ligne(fin?.footerText, 300))];
      }
      case 'OrderBump': this.lireOption(e, ou); return [];
      case 'UpsellAgreeButton': case 'UpsellDisagreeButton': return this.oui();
      case 'OrderSummary': {
        if (this.ctx.genre !== 'thankyou' || this.recu) return [];
        this.recu = true;
        return [{ id, type: 'receipt' }];
      }
      case 'ContentBox': {
        const titre = this.ligne(this.titreDe(e), LIMITES.titre);
        const dedans = this.blocs(this.enfants(e), { ...ou, largeur: Math.max(0, ou.largeur - cotes(e, 'Left', 'Right')) });
        return this.avecFond(e, [...(titre ? [{ id, type: 'heading', text: titre, level: 3, size: 'md', align: 'left' } as Bloc] : []), ...dedans], ou);
      }
      case 'Faq': return this.questions(e, ou);
      case 'Countdown': return this.rebours(e);
      case 'HorizontalLine': return [{ id, type: 'divider' }];
      case 'Menu': {
        const liens = objets(e.menuItems).flatMap((x) => [x, ...objets(x.subMenuItems)]).map((x) => { const u = this.lienDuTexte(x.link), t = this.ligne(x.text, 80); return t && u ? `[${t.replace(/[[\]]/g, '')}](${u})` : ''; }).filter(Boolean);
        return liens.length ? [{ id, type: 'text', md: liens.join('\u00a0· '), size: 'sm', align: 'center', muted: false }] : [];
      }
      case 'RawHtml': return this.codeLibre(String(e.html ?? '').slice(0, CODE_MAX), alignDe(e.textAlign));
      // Le contrôle anti-robot de leurs formulaires : les nôtres ont le leur.
      case 'Recaptcha': case 'OptInRecaptcha': case 'ContactUsRecaptcha': return [];
      case 'SalesRedirectionButton': return this.bouton({ ...e, action: 'nextStepRedirection' }, ou);
      case 'DropdownField': case 'TextArea':
        if (this.ctx.champs.has(texte(e.slug) ?? '')) return this.champ(e);
        this.carnet.noter(this.ctx.genre === 'checkout' ? 'champ_commande' : 'champ_formulaire', this.nomDuChamp(e));
        return [];
      default:
        if (DANS_LA_CAISSE.has(type)) return [];
        const dit = typeof e.content === 'string' && texteDe(e.content) ? this.ecrit(e, false) : [];
        if (!dit.length && type && !ENVELOPPES.has(type)) this.carnet.noter('element', type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
        return [...dit, ...this.blocs(this.enfants(e), ou)];
    }
  }

  // Une section reste une section : son fond, sa largeur, l'air qu'elle laisse autour de son contenu.
  section(e: Obj, ou: Ou): Bloc[] {
    const enfants = this.enfants(e), la = this.contenu(e);
    const blocks = this.avecFond(e, this.blocs(enfants, { ...ou, largeur: la }), { ...ou, largeur: la }).flatMap((b) => (b.type === 'section' ? b.blocks : [b]));
    if (!blocks.length || ou.colonnes) return blocks;
    // Le fond de la section, ou celui de sa seule rangée : d'un bord à l'autre de l'écran, elle couvre la section.
    const fonds = [e.backgroundColor, enfants.length === 1 ? enfants[0].backgroundColor : null].map((c) => couleurVue(c, this.fond));
    if (e.contentWidth === 'fullPage' && !cotes(e, 'Top', 'Right', 'Bottom', 'Left')) fonds.reverse();
    const teinte = fonds[0] ?? fonds[1];
    const largeur = this.largeurDe(e);
    return [{ id: idBloc(), type: 'section', background: teinte && teinte !== this.fond ? teinte : '', padding: this.air(e, enfants, blocks), width: largeur === this.largeur ? 'page' : largeur, blocks }];
  }
  // L'air au-dessus et au-dessous : celui de la section, plus celui de sa première et de sa dernière rangée.
  private air(e: Obj, enfants: Obj[], blocs: Bloc[]): BlocSection['padding'] {
    const bout = (x: Obj | undefined, cote: string) => (x?.type === 'Row' ? cotes(x, cote) : 0);
    const px = (cotes(e, 'Top', 'Bottom') + bout(enfants[0], 'Top') + bout(enfants[enfants.length - 1], 'Bottom')) / 2;
    return px < 8 && blocs.every((b) => b.type === 'image') ? 'none' : px < 44 ? 'sm' : px < 88 ? 'md' : 'lg';
  }

  /** Les colonnes d'une rangée. Une galerie met souvent des rangées dans ses colonnes : ses images forment une seule rangée. */
  private colonnes(e: Obj): { cols: { c: Obj; part: number }[]; galerie: boolean } {
    const cols = this.enfants(e).map((c) => ({ c, part: partDe(c) }));
    const image = (c: Obj) => { const x = this.tout(c); return x.every((y) => ['Column', 'Row', 'Image'].includes(String(y.type))) && x.filter((y) => y.type === 'Image' || this.imageDeFond(y)).length === 1; };
    const siennes = cols.map(({ c, part }) => {
      const dedans = this.visibles(c), rang = dedans.length === 1 && dedans[0].type === 'Row' ? this.visibles(dedans[0]) : [];
      return rang.every(image) ? rang.map((x) => ({ c: x, part: (part * partDe(x)) / 12 })) : [];
    });
    const galerie = cols.length > 1 && siennes.every((x) => x.length);
    return { cols: galerie ? siennes.flat() : cols, galerie };
  }
  rangee(e: Obj, ou: Ou): Bloc[] {
    const largeur = Math.max(0, ou.largeur - cotes(e, 'Left', 'Right'));
    const { cols, galerie } = this.colonnes(e);
    // Des colonnes dans une colonne : empilées.
    if (ou.colonnes || cols.length < 2) return this.avecFond(e, cols.flatMap(({ c, part }) => this.element(c, { ...ou, largeur: (largeur * part) / 12 })), ou);
    const pleines = cols.map(({ c, part }) => { const la = (largeur * part) / 12; return { part, la, centre: c.alignSelf === 'center', blocs: this.element(c, { colonnes: false, largeur: la }) }; }).filter((x) => x.blocs.length);
    if (pleines.length < 2) return this.avecFond(e, pleines.flatMap((x) => x.blocs), ou);
    // Une photo de galerie remplissait sa colonne : elle remplit la nôtre, plus large.
    if (galerie) pleines.forEach((x) => x.blocs.forEach((b) => { if (this.pixels.get(b.id) === x.la) this.pixels.delete(b.id); }));
    this.avecFond(e, pleines[0].blocs, ou);
    // Une rangée de quatre devient deux rangées de deux.
    const parRang = pleines.length <= 3 ? pleines.length : pleines.length % 2 === 0 ? 2 : 3;
    const sortie: Bloc[] = [];
    for (let i = 0; i < pleines.length; i += parRang) {
      const rang = pleines.slice(i, i + parRang);
      if (rang.length === 1) { sortie.push(...rang[0].blocs); continue; }
      const [a, b] = rang;
      sortie.push({
        id: idBloc(), type: 'columns', cols: rang.map((x) => aPlat(x.blocs, this.pixels)), valign: rang.some((x) => x.centre) ? 'center' : 'top',
        // 7 et 5 sur 12 restent deux moitiés ; 8 et 4 font deux tiers et un tiers.
        ratio: rang.length === 2 && a.part >= b.part * 1.45 ? '2-1' : rang.length === 2 && b.part >= a.part * 1.45 ? '1-2' : '1-1',
      });
    }
    return sortie;
  }

  ecrit(e: Obj, titre: boolean): Bloc[] {
    const html = String(e.content ?? '').slice(0, TEXTE_MAX);
    const nu = texteDe(html);
    if (enPlace(nu)) return [];
    const taille = nombre(e.fontSize) ?? (titre ? 32 : this.defaut), align = alignDe(e.textAlign), lie = /<a\b[^>]*\shref\s*=/i.test(html);
    // Nos titres n'ont pas de lien : un petit titre qui en porte un devient un texte.
    if (titre && lie && taille < 28) return this.ecrit({ ...e, content: html.replace(/<(\/?)h[1-6]\b/gi, '<$1p') }, false);
    this.police(e);
    // Un texte court et bien plus gros que le texte courant de la page est un titre, même s'il n'en porte pas le nom.
    const gros = taille >= 28 && taille >= this.courant * 1.4 && nu.length <= 200 && !/<a\b/i.test(html);
    if ((titre || gros) && !/<(ul|ol|img|table)\b/i.test(html)) {
      const text = this.ctx.personnel(html.split(/<br\s*\/?>|<\/(?:p|h[1-6]|div)>/i).map(texteDe).filter(Boolean).join('\n'));
      if (!text) return [];
      if (text.length <= LIMITES.titre) {
        const n = /<h([1-3])\b/i.exec(html), level = (n ? Number(n[1]) : titre ? 2 : 3) as 1 | 2 | 3;
        if (lie) this.carnet.noter('titre_lien', nu);
        return [{ id: idBloc(), type: 'heading', text, level, size: tailleTitre(taille), align }];
      }
    }
    // Le gras du texte entier est un réglage de l'élément, ou le nom de sa police (« OutfitSemiBold »).
    const gras = (nombre(e.fontWeight) ?? 400) >= 600 || /bold|black|heavy/i.test(texte(e.fontFamily) ?? '');
    return this.enTexte(this.markdown(gras ? `<strong>${html}</strong>` : html), tailleTexte(taille), align);
  }
  private enTexte(md: string, size: Taille, align: Alignement): Bloc[] {
    return couper(md).map((x) => ({ id: idBloc(), type: 'text', md: x, size, align, muted: false }));
  }
  /** Quelques mots sans mise en forme. */
  private court(mots: string, align: Alignement): Bloc[] {
    return this.enTexte(enMd(mots), 'sm', align);
  }

  liste(e: Obj): Bloc[] {
    return autourDesListes(String(e.content ?? '').slice(0, TEXTE_MAX)).flatMap((x) => (x.liste ? this.points(e, x.html) : this.ecrit({ ...e, content: x.html }, false)));
  }
  private points(e: Obj, html: string): Bloc[] {
    const points = html.split(/<li\b[^>]*>/i).slice(1).map((x) => this.ctx.personnel(texteDe(x.replace(/<\/li>[\s\S]*$/i, '')))).filter(Boolean);
    if (!points.length) return this.ecrit({ ...e, content: html }, false);
    this.police(e);
    const size = tailleTexte(nombre(e.fontSize) ?? this.defaut);
    const numeros = /<ol\b/i.test(html), debut = nombre(e.listStart) ?? 1;
    // Un texte garde les liens, un numéro de départ et les longs points ; nos listes, non.
    if (points.length > LIMITES.elements || points.some((p) => p.length > 400) || (numeros && debut !== 1) || /<a\b[^>]*\shref\s*=/i.test(html)) {
      return this.enTexte(this.markdown(numeros ? html.replace(/<ol\b/i, `<ol start="${Math.round(debut)}"`) : html), size, 'left');
    }
    const classe = `${e.listItemClassName ?? ''}`;
    const icon = numeros ? 'number' : /times|xmark|ban|close/.test(classe) ? 'cross' : !classe || /check|tick|thumbs-up/.test(classe) ? 'check' : 'dot';
    return [{ id: idBloc(), type: 'bullets', items: points, icon, size }];
  }

  video(url: string | null, id: string): Bloc[] {
    if (!url) return [];
    if (lireVideo(url)) {
      if (/cloudfront\.net|systeme\.io/i.test(url)) this.carnet.noter('video_hebergee');
      return [{ id, type: 'video', url }];
    }
    this.carnet.noter('video_absente', url.slice(0, 200));
    return [];
  }

  // Du code collé : une vidéo se reconnaît, un texte reste, chacun à sa place ; une feuille de style ne manque à personne.
  // Le reste est signalé, avec l'adresse de ce qu'un autre site montrait là : un calendrier, un formulaire, une carte.
  codeLibre(html: string, align: Alignement): Bloc[] {
    const morceaux = html.replace(/<!--[\s\S]*?-->|<style\b[\s\S]*?<\/style\s*>/gi, '').split(/(<iframe\b[\s\S]*?<\/iframe\s*>)/i);
    const autour = morceaux.filter((_, i) => i % 2 === 0).join('').trim(), actif = /<script\b|<iframe\b|<form\b/i.test(autour);
    if (actif || texteDe(autour) || (autour && morceaux.length === 1)) this.carnet.noter('code');
    return morceaux.flatMap((x, i): Bloc[] => {
      if (i % 2 === 0) return actif ? [] : this.enTexte(this.markdown(x), 'md', align);
      const url = decoder(/\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(x)?.slice(1).find(Boolean) ?? '').trim().replace(/^\/\//, 'https://');
      if (lireVideo(url)) return [{ id: idBloc(), type: 'video', url }];
      this.carnet.noter('code', url);
      return [];
    });
  }

  // ── Formulaires et boutons ──
  /** Ce que demande une question : les mots au-dessus du champ, sinon ceux écrits dedans. */
  private nomDuChamp(e: Obj): string { return this.motsDe(e.label) || this.motsDe(e.placeholder); }
  champ(e: Obj): Bloc[] {
    const slug = texte(e.slug) ?? 'email', mots = this.nomDuChamp(e), defaut = LIBELLES[CHAMPS_DE_BASE[slug] ?? ''] ?? slug.replace(/_/g, ' ');
    if (this.ctx.genre === 'checkout') { if (!CHAMPS_DE_COMMANDE.has(slug)) this.carnet.noter('champ_commande', mots || defaut); return []; }
    const name = CHAMPS_DE_BASE[slug] ?? this.ctx.champs.get(slug);
    if (!name) { this.carnet.noter('champ_formulaire', mots || defaut); return []; }
    if (!this.champs.some((c) => c.name === name)) {
      this.champs.push({ name, label: this.tenir(mots, 80).replace(/[.…:]+$/, '').trim() || defaut, required: name === 'email' || e.optional !== true, country: '' });
    }
    return [];
  }

  // Un formulaire d'un seul tenant range dedans ses questions, ses cases et son bouton, que d'autres pages posent un à un.
  formulaireEntier(e: Obj, ou: Ou): Bloc[] {
    const pieces = objets(e.subEntities), fin = pieces.find((x) => x.type === 'submit_button');
    if (!pieces.length) return this.blocs(this.enfants(e), ou);
    const [champs, accords] = [this.champs, this.accords];
    this.champs = []; this.accords = [];
    for (const x of pieces) if (x !== fin) this.traduire({ ...x, type: PIECES[String(x.type)] ?? x.type }, ou);
    const blocs = this.bouton({ ...(estObj(e.buttonCommonStyles) ? e.buttonCommonStyles : {}), ...fin, ...(estObj(e.action) ? e.action : {}), action: 'sendForm' }, ou);
    this.champs = champs; this.accords = accords;
    return blocs;
  }

  // Les mots des cases à cocher vont sous le bouton d'un formulaire, qui les garde avec l'inscription ; cette mention est
  // sans liens, qui suivent donc juste après.
  inscription(bouton: string, note: string): Bloc[] {
    const fields = this.champs.length ? this.champs : [{ name: 'email', label: 'Email', required: true, country: '' }], accords = this.accords;
    this.champs = [];
    this.accords = [];
    const accord = this.tenir([note, ...accords.map((a) => a.mots)].filter(Boolean).join(' '), 600);
    return [{ id: idBloc(), type: 'optin', title: '', fields, button: bouton || 'Sign up', note: accord, sms_text: '', look: 'card' }, ...this.mention(liensDe(accords))];
  }
  private mention(md: string): Bloc[] { return md ? [{ id: idBloc(), type: 'text', md, size: 'sm', align: 'center', muted: true }] : []; }
  /** Une case posée après le dernier bouton de la page. */
  finirAccords(blocs: Bloc[]): Bloc[] {
    const accords = this.accords, f = [...tousLesBlocs(blocs)].filter((b): b is BlocInscription => b.type === 'optin').pop();
    if (!accords.length) return blocs;
    this.accords = [];
    if (f) f.note = this.tenir([f.note, ...accords.map((a) => a.mots)].filter(Boolean).join(' '), 600);
    return blocs.concat(this.mention(f ? liensDe(accords) : accords.map((a) => a.md).join('\n\n')));
  }

  // Où mène le visiteur après le formulaire : le premier bouton qui le dit décide pour l'étape. Sans l'adresse qu'il
  // annonce, leur formulaire laisse le visiteur sur la page.
  apresFormulaire(e: Obj): void {
    if (this.suite) return;
    const url = e.redirectionType === 'customUrl' ? adresseSure(this.lien(e.urlRedirect)) : null, merci = estObj(e.successOptInScreen) ? e.successOptInScreen : {};
    const mots = [e.optInSuccessText, merci.headingText, merci.text].map((x) => this.ligne(x, 300)).filter(Boolean).join('\n');
    this.suite = {
      ...(url ? { after_optin: 'url', redirect_url: url } : e.redirectionType === 'none' || e.redirectionType === 'customUrl' ? { after_optin: 'message', message: mots || 'Thank you, you’re signed up.' } : { after_optin: 'next' }),
    };
  }

  bouton(e: Obj, ou: Ou): Bloc[] {
    const label = this.ligne(e.text, LIMITES.libelle), note = this.ligne(e.subText, 200);
    const c = couleurVue(e.background, this.fond) ?? couleurVue(e.backgroundColor, this.fond);
    if (c && c !== this.fond) compter(this.boutons, c);
    if (e.action === 'sendForm') {
      if (this.ctx.genre === 'checkout') return this.bonDeCommande(label, note);
      this.apresFormulaire(e);
      return this.inscription(label, note);
    }
    const bloc = (d: Pick<BlocBouton, 'action' | 'url' | 'block'>): Bloc[] => [{
      id: idBloc(), type: 'button', label: label || 'Continue', note, ...d, step: '', size: (nombre(e.textFontSize) ?? 18) >= 18 ? 'lg' : 'md', full: e.width === '100%', align: alignDe(e.alignSelf), look: 'solid',
    }];
    const versUnLien = (v: unknown): Bloc[] => {
      const url = adresseSure(v);
      if (!url) this.carnet.noter('bouton_lien', label || undefined);
      return bloc(url ? { action: 'url', url } : { action: 'block', url: '', block: '' });
    };
    if (e.action === 'showPopup') {
      const id = fenetreDe(e);
      if (!id || !this.un(id)) return versUnLien(null);
      const dedans = this.places.get(id) === e ? this.popup(id, label, ou) : [];
      if (dedans.length) return dedans;
      if (!this.ouvertes.has(id)) this.ouvertes.set(id, label);
      return bloc({ action: 'block', url: '', block: id });
    }
    if (e.action === 'downloadFile') {
      const url = this.fichier(e.fileId);
      if (url) this.carnet.noter('bouton_fichier', label || undefined);
      return versUnLien(url);
    }
    if (e.action === 'blogLink' || e.action === 'WebsitePageLink') return versUnLien(this.lien(e.websiteLink) ?? this.lien(e.linkUrl));
    if (e.action === 'openUrl' || (e.redirectionType === 'customUrl' && texte(e.urlRedirect))) {
      const brut = e.action === 'openUrl' ? e.linkUrl : e.urlRedirect, nom = this.cible(brut);
      return nom ? bloc({ action: 'block', url: '', block: nom }) : versUnLien(this.lien(brut));
    }
    return bloc({ action: 'next', url: '' });
  }

  /** Ce que contient la fenêtre d'un élément sans bouton, quand c'est lui qui lui donne sa place. */
  private ouvre(e: Obj, ou: Ou): Bloc[] {
    const id = fenetreDe(e);
    return id && this.places.get(id) === e ? this.popup(id, '', ou) : [];
  }
  // Ici, rien ne s'ouvre par-dessus la page : ce qu'une fenêtre contenait est dans la page, une seule fois.
  popup(id: string, label: string, ou: Ou): Bloc[] {
    const p = this.un(id);
    if (!p || this.popups.has(id)) return [];
    this.popups.add(id);
    const [champs, accords] = [this.champs, this.accords];
    this.champs = []; this.accords = [];
    const dedans = this.blocs(this.enfants(p), ou).flatMap((b) => (b.type === 'section' ? b.blocks : [b]));
    this.champs = champs; this.accords = accords;
    this.sorties.set(p, dedans);
    if (dedans.length) this.carnet.noter('fenetre', label || undefined);
    return dedans;
  }

  /** Une fenêtre que rien d'autre n'ouvre qu'un lien dans un texte. */
  ouverteParUnTexte(id: string): boolean {
    return Object.values(this.entites).some((e) => estObj(e) && [e.content, e.html].some((x) => typeof x === 'string' && x.includes(id)));
  }

  bonDeCommande(label: string, ...dessous: string[]): Bloc[] {
    if (this.ctx.genre !== 'checkout' || this.caisse) return [];
    this.caisse = true;
    const accords = this.accords;
    this.accords = [];
    return [{ id: idBloc(), type: 'checkout', button: label || 'Complete my order' }, ...this.mention([...dessous.filter(Boolean).map(enMd), ...accords.map((a) => a.md)].join('\n\n'))];
  }

  // Les mots et l'image d'une option suivent le produit qu'elle ajoute : notre bon de commande les montre lui-même. Une page
  // n'en a qu'une ; ses mots y sont sans mise en forme.
  private lireOption(e: Obj, ou: Ou): void {
    if (this.ctx.genre !== 'checkout' || this.option) return;
    const dedans = [...tousLesBlocs(this.blocs(this.enfants(e), ou))], image = dedans.find((b) => b.type === 'image');
    const dire = (b: Bloc): string => {
      if (b.type === 'heading') return b.text;
      if (b.type === 'bullets') return b.items.map((x) => `• ${x}`).join('\n');
      if (b.type === 'text') return enClair(b.md);
      if (b.type === 'button' || b.type === 'optin' || b.type === 'video' || b.type === 'countdown') this.carnet.noter('element', `${b.type === 'optin' ? 'form' : b.type} in an order bump`);
      return '';
    };
    this.option = { offre: null, titre: this.ligne(e.title, 120), texte: this.tenir(dedans.map(dire).filter(Boolean).join('\n'), 600), image: image?.type === 'image' ? image.url : null };
  }

  oui(): Bloc[] {
    if ((this.ctx.genre !== 'upsell' && this.ctx.genre !== 'downsell') || this.offre) return [];
    this.offre = true;
    const mots = (t: string) => this.ligne(Object.values(this.entites).filter(estObj).find((x) => x.type === t && texte(x.text))?.text, LIMITES.libelle);
    return [{ id: idBloc(), type: 'offer', yes: mots('UpsellAgreeButton') || 'Yes, add this to my order', no: mots('UpsellDisagreeButton') || 'No thanks' }];
  }

  questions(e: Obj, ou: Ou): Bloc[] {
    const items = this.enfants(e).map((i) => ({ q: this.ligne(i.title, 300), a: this.tenir(this.enMarkdown(this.blocs(this.enfants(i), { ...ou, colonnes: true })), 5000) })).filter((x) => x.q);
    const sortie: Bloc[] = [];
    for (let i = 0; i < items.length; i += LIMITES.elements) sortie.push({ id: idBloc(), type: 'faq', items: items.slice(i, i + LIMITES.elements) });
    return sortie;
  }
  // La réponse d'une question n'est que du texte : ses blocs y deviennent du Markdown.
  enMarkdown(blocs: Bloc[]): string {
    return blocs.map((b) => {
      switch (b.type) {
        case 'text': return b.md;
        case 'heading': return `**${b.text.replace(/\n/g, ' ')}**`;
        case 'bullets': return b.items.map((x) => `- ${x}`).join('\n');
        case 'image': return `![${b.alt}](${b.url})`;
        case 'button': if (b.action === 'url') return `[${b.label}](${b.url})`; break;
        case 'video': this.carnet.noter('video_absente', b.url); return '';
        case 'divider': return '';
      }
      this.carnet.noter('element', `${b.type === 'optin' ? 'form' : b.type} in an answer`);
      return '';
    }).filter(Boolean).join('\n\n');
  }

  rebours(e: Obj): Bloc[] {
    // Les réglages de chaque sorte de compte à rebours sont rangés sous son nom : { countdownType: 'fixed', fixed: { date } }.
    const sorte = estObj(e[String(e.countdownType)]) ? (e[String(e.countdownType)] as Obj) : {};
    const n = (k: string) => Math.max(0, nombre(sorte[k]) ?? nombre(e[k]) ?? 0);
    const date = [sorte.date, e.date, e.endDate].map((d) => (typeof d === 'number' ? d : Date.parse(texte(d) ?? ''))).find((d) => Number.isFinite(d) && Math.abs(d) < 8e15);
    const fixe = e.countdownType === 'fixed' && date !== undefined ? new Date(date).toISOString() : '';
    // Une durée pour « delay » seul : dans « daily », ces mêmes nombres sont l'heure à laquelle il finit chaque jour.
    const minutes = e.countdownType === 'delay' ? Math.round(n('days') * 1440 + n('hours') * 60 + n('minutes') + n('seconds') / 60) : 0;
    if (!fixe && !minutes) this.carnet.noter('rebours');
    // La page qui s'ouvre à la fin. Une étape du même tunnel n'a son identifiant qu'à l'écriture (ecriture-tunnels.ts) : d'ici
    // là, son adresse attend dans le message de fin.
    const fin = e.action === 'redirection' ? adresseSure(this.lien(e.redirectUrl)) : null, etape = fin && this.ctx.duTunnel?.(fin) ? fin.split(/[?#]/)[0] : '';
    if (e.action === 'redirection' && !etape) this.carnet.noter('rebours_fin', fin ?? undefined);
    return [{ id: idBloc(), type: 'countdown', mode: fixe ? 'fixed' : 'visitor', until: fixe, minutes: Math.min(525_600, minutes || 1440), label: '', end: 'zero', message: etape, step: '', align: 'center' }];
  }
}

// Dans une colonne, ni colonnes ni section : leurs blocs s'empilent. Une icône posée à côté d'un texte passe au-dessus,
// du même côté que lui.
function aPlat(blocs: Bloc[], pixels: Map<string, number>): Bloc[] {
  return blocs.flatMap((b) => {
    if (b.type === 'section') return aPlat(b.blocks, pixels);
    if (b.type !== 'columns') return [b];
    const plat = b.cols.flatMap((c) => aPlat(c, pixels)), mots = plat.find((x) => x.type === 'heading' || x.type === 'text');
    return plat.map((x) => (mots && x.type === 'image' && (pixels.get(x.id) ?? ECRAN) < 120 ? { ...x, align: (mots as BlocTitre).align } : x));
  });
}

/** Des mots tout simples, dans l'écriture d'un texte. */
const enMd = (mots: string): string => htmlVersMarkdown(mots.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
/** L'inverse : un texte sans sa mise en forme, une ligne par paragraphe ou par point. */
const enClair = (md: string): string => markdownVersHtml(md).replace(/<li\b[^>]*>/gi, '• ').split(/<br\s*\/?>|<\/(?:p|h[1-6]|li|tr)>/i).map(texteDe).filter((x) => x && x !== '•').join('\n');

/** Une liste et ce qui est écrit autour, dans l'ordre. Deux listes que rien ne sépare n'en font qu'une. */
function autourDesListes(html: string): { liste: boolean; html: string }[] {
  const sortie: { liste: boolean; html: string }[] = [];
  let etage = 0, debut = 0;
  const poser = (liste: boolean, fin: number) => {
    const s = html.slice(debut, fin), d = sortie[sortie.length - 1];
    debut = fin;
    if (!texteDe(s) && !/<img\b/i.test(s)) return;
    if (d?.liste === liste) d.html += s; else sortie.push({ liste, html: s });
  };
  for (const m of html.matchAll(/<(\/?)(?:ul|ol)\b[^>]*>/gi)) {
    if (!m[1]) { if (!etage++) poser(false, m.index); }
    else if (etage && !--etage) poser(true, m.index + m[0].length);
  }
  poser(etage > 0, html.length);
  return sortie;
}

/** Les liens de quelques textes, sur une ligne. */
const liensDe = (a: { md: string }[]): string => a.flatMap((x) => x.md.match(/(?<!!)\[(?:[^\]\\]|\\.)*\]\([^)\s]+\)/g) ?? []).join('\u00a0· ');

/** La fenêtre qu'ouvre un bouton, une image, une icône, ou la fin d'un sondage. */
const fenetreDe = (e: Obj): string | null => ident(e.type === 'Image' || e.type === 'Survey' || (e.type === 'Icon' && e.action === 'ShowPopup') ? e.popupId : e.action === 'showPopup' ? e.popup : null);
/** Ce qu'une adresse dit d'elle-même : son site et sa page, un numéro, un e-mail. */
const nomDuLien = (u: string): string => u.replace(/^(https:\/\/(www\.)?|mailto:|tel:)/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').slice(0, 80);
/** La part d'une colonne, sur douze. */
const partDe = (c: Obj): number => Math.min(12, Math.max(1, nombre(c.size) ?? 12));
// La plus proche de nos tailles, sur un ordinateur : titres de 60, 40, 27 et 18 pixels, textes de 21, 17 et 15.
const tailleTitre = (px: number): BlocTitre['size'] => (px >= 50 ? 'xl' : px >= 34 ? 'lg' : px >= 23 ? 'md' : 'sm');
const tailleTexte = (px: number): Taille => (px < 16 ? 'sm' : px >= 20 ? 'lg' : 'md');

// Les blocs où nos propres mots s'ajoutent à ceux de la page : ils sont en anglais.
const EN_ANGLAIS = new Set<Bloc['type']>(['optin', 'checkout', 'offer', 'receipt', 'countdown']);

// Un texte trop long se coupe entre deux paragraphes.
function couper(md: string): string[] {
  const sortie: string[] = [];
  for (const p of md.split('\n\n')) {
    const d = sortie.length - 1;
    if (d >= 0 && sortie[d].length + p.length + 2 <= LIMITES.texte) sortie[d] += `\n\n${p}`;
    else for (let i = 0; i < Math.max(1, p.length); i += LIMITES.texte) if (p.slice(i, i + LIMITES.texte).trim()) sortie.push(p.slice(i, i + LIMITES.texte));
  }
  return sortie;
}

export function traduirePage(etat: Obj, ctx: ContextePage): PageTraduite {
  const t = new Traducteur(etat, ctx);
  const page = etat.page as Obj;
  const racines = Object.values(t.entites).filter((e): e is Obj => estObj(e) && !texte(e.parentId));
  const corps = racines.find((e) => e.type === 'Body');
  t.fond = couleurVue(corps?.backgroundColor) ?? STYLE_DEFAUT.background;
  if (corps) { t.reglerLargeur(corps); t.placerFenetres(corps); }
  const ou: Ou = { colonnes: false, largeur: LA_BAS.wide };
  let blocks = corps ? t.blocs(t.enfants(corps), ou) : [];

  // Une fenêtre que seul le haut de la page ouvre, ou une autre fenêtre : à la fin, où mène son bouton.
  for (const [id, label] of t.ouvertes) blocks = blocks.concat(t.popup(id, label, ou));
  // Une fenêtre qui s'ouvrait seule, avec un formulaire : sans elle, la page n'inscrirait personne.
  const formulaire = (b: Bloc[]): boolean => JSON.stringify(b).includes('"type":"optin"');
  for (const p of racines.filter((e) => e.type === 'Popup' && !t.popups.has(String(e.id)))) {
    if (!t.porteQuelqueChose(p)) continue;
    const seule = p.openAutomatically === true || p.openOnMobileAutomatically === true || p.openOnExit === true;
    if ((seule || !formulaire(blocks)) && ctx.genre === 'optin') blocks = blocks.concat(t.popup(String(p.id), texte(p.title) ?? '', ou));
    else if (seule || t.ouverteParUnTexte(String(p.id))) t.carnet.noter('fenetre_perdue', texte(p.title) ?? undefined);
  }
  if (t.champs.length && ctx.genre !== 'checkout') blocks.push(...t.inscription('', ''));
  // Le bouton qui encaisse manque : une page de commande ou une offre ne sert à rien sans lui.
  if (ctx.genre === 'checkout' && !t.caisse) blocks.push(...t.bonDeCommande(''));
  if ((ctx.genre === 'upsell' || ctx.genre === 'downsell') && !t.offre) blocks.push(...t.oui());
  blocks = t.raccrocher(t.finirAccords(blocks));

  ajuster(blocks, ICI[t.largeur], t.largeur, t.pixels);
  const police = premierDe(t.polices) ?? (estObj(page.globalSettings) ? texte(page.globalSettings.fontFamily) : null) ?? '';
  const style: StylePage = { ...STYLE_DEFAUT, accent: premierDe(t.boutons) ?? STYLE_DEFAUT.accent, background: t.fond, width: t.largeur, font: RONDE.test(police) ? 'rounded' : SERIF.test(police) && !/sans/i.test(police) ? 'serif' : 'system' };
  const { page: lue, problemes } = lirePage({ blocks, style });
  for (const p of problemes) t.carnet.noter('page_coupee', p.message);

  if (!/^en([-_]|$)/i.test(texte(page.locale) ?? 'en') && [...tousLesBlocs(lue.blocks)].some((b) => EN_ANGLAIS.has(b.type))) t.carnet.noter('page_langue');

  // Chez eux, un moteur de recherche peut montrer toute page qu'on ne lui a pas cachée. Ici aussi, sauf ce qui suit une
  // inscription ou un achat, et le formulaire fait pour un autre site, qui n'a pas de page à lui là-bas.
  const seo = estObj(page.seo) ? page.seo : {}, cachee = seo.index != null && seo.index !== true;
  const publique = ctx.genre !== 'thankyou' && ctx.genre !== 'upsell' && ctx.genre !== 'downsell' && page.type !== 'popup' && page.type !== 'inline';
  if (ident(seo.socialImage)) t.carnet.noter('image_partage');
  const achat = estObj(etat.payment) ? etat.payment : {}, enOption = lireJson(achat.offerBump);
  const prixDe = (offre: unknown) => (estObj(offre) ? objets(offre.pricePlans) : []).map((p) => ident(p.id)).filter((x): x is string => x !== null);
  return {
    blocks: lue.blocks, style: lue.style, notes: t.carnet.notes(), prix: prixDe(lireJson(achat.offer)),
    option: t.option && { ...t.option, offre: estObj(enOption) ? ident(enOption.id) : null },
    // Une option n'a qu'un prix : le premier de l'offre, ou celui du produit physique lui-même, quelle que soit sa version.
    prixOptions: new Map(objets(lireJson(achat.offerBumps)).flatMap((o) => {
      const id = ident(o.id), prix = prixDe(o)[0] ?? (estObj(o.product) && estObj(o.product.pricePlan) ? ident(o.product.pricePlan.id) : null);
      return id && prix ? [[id, prix] as const] : [];
    })),
    reglages: {
      seo_title: t.ligne(seo.title, 120), seo_description: t.ligne(seo.description, 300), indexable: publique && !cachee,
      // Leur double inscription vaut pour toute la page, même si elle se règle sur un bouton.
      ...(formulaire(lue.blocks) ? { ...(t.suite ?? { after_optin: 'next' as const }), ...(page.doubleOptIn === true ? { double_optin: true } : {}) } : {}),
    },
  };
}

function lireJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v) as unknown; } catch { return null; }
}
