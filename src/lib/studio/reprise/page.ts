// Une page publiée chez systeme.io, vers les blocs d'une page de tunnel. L'API ne rend pas le contenu d'une page ; la page
// publique, elle, le porte en entier dans son HTML, sous la forme d'un arbre d'éléments. On en reprend les textes, les
// titres, les listes, les images, les vidéos, les boutons, les formulaires, les questions et les colonnes ; les polices,
// les espacements et les animations suivent notre style.
//
// Aucune lecture ici (ni base, ni réseau) : les images et les liens gardent leur adresse d'origine, que l'écriture
// remplace ensuite (ecriture-tunnels.ts). Ce qui ne se traduit pas est noté, jamais passé sous silence.
import { lireVideo } from '../../video';
import {
  adresseSure, idBloc, lirePage, LIMITES, NOTE_INSCRIPTION, STYLE_DEFAUT,
  type Alignement, type Bloc, type BlocInscription, type ChampInscription, type StylePage, type Taille,
} from '../tunnels/pages';
import type { Genre } from '../tunnels/modeles';
import { estObj, ident, objets, texte, type Obj } from './api';
import { decoder, htmlVersMarkdown, texteDe } from './html';
import { Carnet, type Note } from './phrases';

// ── L'état de la page ───────────────────────────────────────────────────────────────────────────────────────
const MARQUE = 'window.__PRELOADED_STATE__';

/** L'arbre d'une page publique, ou null : page absente, protégée, ou qui n'est pas de chez systeme.io. */
export function etatDeLaPage(html: string): Obj | null {
  const i = html.indexOf(MARQUE);
  const debut = i < 0 ? -1 : html.indexOf('{', i), fin = debut < 0 ? -1 : html.indexOf('</script', debut);
  if (fin < 0) return null;
  // Du JSON écrit pour un script : « < » y est \x3c, que JSON ne connaît pas.
  const json = html.slice(debut, fin).trim().replace(/;\s*$/, '').replace(/\\(\\|x([0-9a-fA-F]{2}))/g, (_, a: string, h?: string) => (h ? `\\u00${h}` : `\\${a}`));
  try {
    const o = JSON.parse(json) as unknown;
    return estObj(o) && estObj(o.page) && estObj(o.page.entities) && o.page.type !== 'not_found' ? o : null;
  } catch {
    return null;
  }
}

// ── Couleurs et tailles ─────────────────────────────────────────────────────────────────────────────────────
/** « rgba(0, 0, 0, 0.8) » posé sur un fond : la couleur qu'on voit. null : transparente ou illisible. */
export function couleurVue(v: unknown, fond = '#ffffff'): string | null {
  if (typeof v !== 'string') return null;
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
const alignDe = (v: unknown): Alignement => (v === 'center' ? 'center' : v === 'right' || v === 'flex-end' ? 'right' : 'left');
const enPlace = (v: unknown): boolean => typeof v === 'string' && /^%[A-Z0-9_]+%$/.test(v.trim()); // une valeur que leur serveur remplit

const SERIF = /georgia|times|garamond|playfair|merriweather|lora|serif$|baskerville|crimson|cormorant|bitter|slab|bodoni|caslon|didot|libre|spectral|cinzel|abril/i;
const RONDE = /nunito|quicksand|varela round|rounded|comfortaa|fredoka|baloo|dosis/i;

// ── Les champs d'un formulaire ──────────────────────────────────────────────────────────────────────────────
export const CHAMPS_DE_BASE: Record<string, string> = { email: 'email', first_name: 'first_name', surname: 'last_name', last_name: 'last_name', phone_number: 'phone' };
// Ce qu'un bon de commande demande de lui-même.
const CHAMPS_DE_COMMANDE = new Set(['email', 'first_name', 'surname', 'last_name', 'country', 'postcode', 'city', 'state', 'street_address', 'address']);
const LIBELLES: Record<string, string> = { email: 'Email', first_name: 'First name', last_name: 'Last name', phone: 'Phone' };

// Les pièces d'un bon de commande que le nôtre porte déjà.
const DANS_LA_CAISSE = new Set(['CustomerType', 'PaymentMethod', 'OfferPrice', 'Coupon', 'ShippingFees', 'TwoStepPaymentForm', 'OrderBump', 'PaymentForm', 'OfferPrices', 'ShippingAddress', 'TaxNumber']);

export interface ContextePage {
  genre: Genre;
  /** Le nom de nos champs personnalisés, par identifiant de champ chez systeme.io : custom:<clé>. */
  champs: Map<string, string>;
  /** Les champs personnels d'un texte, dans notre écriture. */
  personnel: (t: string) => string;
}
export interface ReglagesPage { seo_title?: string; seo_description?: string; indexable: boolean; after_optin?: 'next' | 'url' | 'message'; redirect_url?: string; message?: string }
export interface PageTraduite { blocks: Bloc[]; style: StylePage; reglages: ReglagesPage; /** Les prix d'un bon de commande, par leur identifiant là-bas. */ prix: string[]; notes: Note[] }

type Ou = { colonnes: boolean; largeur: number };
// Une vraie page a quelques centaines d'éléments, sur une douzaine d'étages. Au-delà, son arbre tourne en rond.
const ELEMENTS_MAX = 5000, ETAGES_MAX = 60, TEXTE_MAX = 200_000, CODE_MAX = 50_000;

class Traducteur {
  carnet = new Carnet();
  entites: Obj;
  fichiers: Obj;
  champs: ChampInscription[] = [];
  accords: string[] = [];
  suite: Pick<ReglagesPage, 'after_optin' | 'redirect_url' | 'message'> | null = null;
  caisse = false;
  offre = false;
  recu = false;
  popups = new Set<string>();
  boutons = new Map<string, number>();
  polices = new Map<string, number>();
  fond = '#ffffff';
  private vus = 0;
  private etage = 0;

  constructor(etat: Obj, private ctx: ContextePage) {
    this.entites = (etat.page as Obj).entities as Obj;
    this.fichiers = estObj(etat.files) ? etat.files : {};
  }

  un(id: unknown): Obj | null {
    const e = typeof id === 'string' && Object.prototype.hasOwnProperty.call(this.entites, id) ? this.entites[id] : null;
    return estObj(e) ? e : null;
  }
  // Les enfants visibles : ce qui n'est montré que sur téléphone double presque toujours ce qui est montré sur ordinateur.
  enfants(e: Obj): Obj[] {
    const tous = (Array.isArray(e.childIds) ? e.childIds : []).map((id) => this.un(id)).filter((x): x is Obj => x !== null);
    return tous.filter((x) => {
      const a = estObj(x.appearance) ? x.appearance : {};
      if (a.desktop !== false) return true;
      if (a.mobile !== false && this.porteQuelqueChose(x)) this.carnet.noter('page_mobile');
      return false;
    });
  }
  porteQuelqueChose(e: Obj, vus = new Set<Obj>()): boolean {
    if (vus.has(e) || vus.size > ELEMENTS_MAX) return false;
    vus.add(e);
    return (typeof e.content === 'string' && Boolean(texteDe(e.content))) || Boolean(ident(e.fileId)) || Boolean(texte(e.text)) || Boolean(texte(e.url))
      || (Array.isArray(e.childIds) ? e.childIds : []).some((id) => { const x = this.un(id); return x ? this.porteQuelqueChose(x, vus) : false; });
  }

  fichier(id: unknown): string | null {
    const cle = ident(id);
    const f = cle && Object.prototype.hasOwnProperty.call(this.fichiers, cle) ? this.fichiers[cle] : null;
    return estObj(f) ? adresseSure(f.path) ?? adresseSure(f.url) : null;
  }
  // Un lien de la page : https, sinon rien. « http:// » passe en https.
  lien(v: unknown): string | null {
    const s = texte(v);
    if (!s || enPlace(s)) return null;
    if (/^(mailto|tel):/i.test(s)) return s;
    if (/^http:\/\//i.test(s)) this.carnet.noter('lien_http');
    return adresseSure(s.replace(/^http:\/\//i, 'https://').replace(/^\/\/(?=\w)/, 'https://'));
  }
  markdown(html: string): string {
    return htmlVersMarkdown(html, { lien: (u) => this.lien(u), image: (u) => this.lien(u), champs: this.ctx.personnel, titreMin: 2 });
  }
  ligne(v: unknown, max: number): string {
    const s = typeof v === 'string' && !enPlace(v) ? this.ctx.personnel(/<[a-z/]/i.test(v) ? texteDe(v) : decoder(v)).replace(/[\s\u00a0]+/g, ' ').trim() : '';
    return s.slice(0, max);
  }
  police(e: Obj): void { const p = texte(e.fontFamily); if (p) this.polices.set(p, (this.polices.get(p) ?? 0) + 1); }

  // ── Les éléments ──
  blocs(elements: Obj[], ou: Ou): Bloc[] {
    return elements.filter((e, i) => !this.etiquette(e, elements[i + 1])).flatMap((e) => this.element(e, ou));
  }
  // Sur un bon de commande, les mots courts posés au-dessus d'un champ (« Payment method ») : le nôtre a déjà les siens.
  etiquette(e: Obj, suivant: Obj | undefined): boolean {
    return this.ctx.genre === 'checkout' && (e.type === 'Text' || e.type === 'Headline') && suivant !== undefined
      && (suivant.type === 'Field' || DANS_LA_CAISSE.has(String(suivant.type))) && texteDe(String(e.content ?? '')).length <= 40;
  }

  element(e: Obj, ou: Ou): Bloc[] {
    if (this.etage >= ETAGES_MAX || ++this.vus > ELEMENTS_MAX) return [];
    this.etage++;
    const sortie = this.traduire(e, ou);
    this.etage--;
    return sortie;
  }
  traduire(e: Obj, ou: Ou): Bloc[] {
    const type = texte(e.type) ?? '';
    const id = idBloc();
    switch (type) {
      case 'Section': return this.section(e, ou);
      case 'Row': return this.rangee(e, ou);
      case 'Column': case 'Carousel': case 'CarouselItem': return this.blocs(this.enfants(e), ou);
      case 'Headline': case 'Text': return this.ecrit(e, type === 'Headline');
      case 'BulletList': return this.liste(e);
      case 'Image': {
        const url = this.fichier(e.fileId) ?? this.lien(e.url);
        if (!url) { if (e.fileId || texte(e.url)) this.carnet.noter('image_absente'); return []; }
        const px = nombre(e.width);
        const width = px === null ? 100 : Math.min(100, Math.max(10, Math.round((px / ou.largeur) * 100)));
        return [{ id, type: 'image', url, alt: this.ligne(e.alt, 300), width: width >= 90 ? 100 : width, align: e.alignSelf === undefined ? 'center' : alignDe(e.alignSelf), rounded: false, link: adresseSure(this.lien(e.link)) ?? '' }];
      }
      case 'Video': return this.video(texte(e.url) ?? this.fichier(e.fileId), id);
      case 'Button': return this.bouton(e, ou);
      case 'Field': return this.champ(e);
      case 'Checkbox': { const t = texteDe(String(e.content ?? '')); if (t) { this.accords.push(t); this.carnet.noter('case_a_cocher'); } return []; }
      case 'PaymentButton': return this.bonDeCommande(this.ligne(e.text, LIMITES.libelle));
      case 'UpsellAgreeButton': case 'UpsellDisagreeButton': return this.oui();
      case 'OrderSummary': {
        if (this.ctx.genre !== 'thankyou' || this.recu) return [];
        this.recu = true;
        return [{ id, type: 'receipt' }];
      }
      case 'ContentBox': {
        const titre = estObj(e.header) && e.header.visibility !== false ? this.ligne(e.header.title, LIMITES.titre) : '';
        return [...(titre ? [{ id, type: 'heading', text: titre, level: 3, size: 'md', align: 'left' } as Bloc] : []), ...this.blocs(this.enfants(e), ou)];
      }
      case 'Faq': return this.questions(e, ou);
      case 'Countdown': return this.rebours(e);
      case 'HorizontalLine': return [{ id, type: 'divider' }];
      case 'Menu': {
        const liens = objets(e.menuItems).map((x) => { const u = this.lien(x.link), t = this.ligne(x.text, 80); return t && u ? `[${t.replace(/[[\]]/g, '')}](${u})` : ''; }).filter(Boolean);
        return liens.length ? [{ id, type: 'text', md: liens.join(' · '), size: 'sm', align: 'center', muted: false }] : [];
      }
      case 'RawHtml': return this.codeLibre(String(e.html ?? '').slice(0, CODE_MAX), id);
      case 'LanguageSwitcher': case 'BlogContentPlaceholder': return [];
      default:
        if (DANS_LA_CAISSE.has(type)) return [];
        if (Array.isArray(e.childIds) && e.childIds.length) return this.blocs(this.enfants(e), ou);
        if (typeof e.content === 'string' && texteDe(e.content)) return this.ecrit(e, false);
        if (type) this.carnet.noter('element', type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
        return [];
    }
  }

  section(e: Obj, ou: Ou): Bloc[] {
    const enfants = this.enfants(e);
    const dedans = this.blocs(enfants, ou);
    if (!dedans.length) return [];
    if (this.fichier(e.backgroundFileId) || (estObj(e.background) && texte(e.background.backgroundImage))) this.carnet.noter('fond_image');
    // Le fond de la section, ou celui de sa seule rangée.
    const teinte = couleurVue(e.backgroundColor, this.fond) ?? (enfants.length === 1 ? couleurVue(enfants[0].backgroundColor, this.fond) : null);
    if (ou.colonnes || !teinte || teinte === this.fond) return dedans;
    return [{ id: idBloc(), type: 'section', background: teinte, padding: 'md', width: 'page', blocks: dedans.filter((b) => b.type !== 'section') }];
  }

  rangee(e: Obj, ou: Ou): Bloc[] {
    const cols = this.enfants(e).map((c) => ({ c, part: Math.min(12, Math.max(1, nombre(c.size) ?? 12)) }));
    // Des colonnes dans une colonne : empilées.
    if (ou.colonnes || cols.length < 2) return cols.flatMap(({ c, part }) => this.element(c, { ...ou, largeur: (ou.largeur * part) / 12 }));
    const pleines = cols.map(({ c, part }) => ({ part, centre: c.alignSelf === 'center', blocs: this.element(c, { colonnes: false, largeur: (ou.largeur * part) / 12 }) })).filter((x) => x.blocs.length);
    if (pleines.length < 2) return pleines.flatMap((x) => x.blocs);
    // Une rangée de quatre devient deux rangées de deux.
    const parRang = pleines.length <= 3 ? pleines.length : pleines.length % 2 === 0 ? 2 : 3;
    const sortie: Bloc[] = [];
    for (let i = 0; i < pleines.length; i += parRang) {
      const rang = pleines.slice(i, i + parRang);
      if (rang.length === 1) { sortie.push(...rang[0].blocs); continue; }
      const [a, b] = rang;
      sortie.push({
        id: idBloc(), type: 'columns', cols: rang.map((x) => aPlat(x.blocs)), valign: rang.some((x) => x.centre) ? 'center' : 'top',
        ratio: rang.length === 2 && a.part >= b.part * 1.4 ? '2-1' : rang.length === 2 && b.part >= a.part * 1.4 ? '1-2' : '1-1',
      });
    }
    return sortie;
  }

  ecrit(e: Obj, titre: boolean): Bloc[] {
    const html = (typeof e.content === 'string' ? e.content : typeof e.html === 'string' ? e.html : '').slice(0, TEXTE_MAX);
    if (enPlace(texteDe(html))) return [];
    this.police(e);
    const taille = nombre(e.fontSize) ?? (titre ? 32 : 18);
    const align = alignDe(e.textAlign);
    if (titre && !/<(ul|ol|img|table)\b/i.test(html)) {
      const lignes = this.ctx.personnel(html.split(/<br\s*\/?>|<\/(?:p|h[1-6]|div)>/i).map(texteDe).filter(Boolean).join('\n'));
      if (!lignes) return [];
      if (lignes.length <= LIMITES.titre) {
        const n = /<h([1-3])\b/i.exec(html);
        return [{ id: idBloc(), type: 'heading', text: lignes, level: (n ? Number(n[1]) : 2) as 1 | 2 | 3, size: taille >= 44 ? 'xl' : taille >= 30 ? 'lg' : taille >= 22 ? 'md' : 'sm', align }];
      }
    }
    const size: Taille = taille <= 14 ? 'sm' : taille >= 22 ? 'lg' : 'md';
    return couper(this.markdown(html)).map((md) => ({ id: idBloc(), type: 'text', md, size, align, muted: false }));
  }

  liste(e: Obj): Bloc[] {
    const html = String(e.content ?? '').slice(0, TEXTE_MAX);
    const points = html.split(/<li\b[^>]*>/i).slice(1).map((x) => this.ctx.personnel(texteDe(x.replace(/<\/li>[\s\S]*$/i, '')))).filter(Boolean);
    this.police(e);
    const taille = nombre(e.fontSize) ?? 18;
    const size: Taille = taille <= 14 ? 'sm' : taille >= 22 ? 'lg' : 'md';
    if (!points.length) return this.ecrit(e, false);
    const classe = `${e.listItemClassName ?? ''}`;
    const icon = /times|xmark|ban|close/.test(classe) ? 'cross' : /circle(?!-)|dot|minus|arrow|chevron|angle/.test(classe) && !/check/.test(classe) ? 'dot' : 'check';
    if (points.length > LIMITES.elements || points.some((p) => p.length > 400)) return couper(points.map((p) => `- ${p}`).join('\n')).map((md) => ({ id: idBloc(), type: 'text', md, size, align: 'left', muted: false }));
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

  // Du code collé : une vidéo se reconnaît, une feuille de style ne manque à personne, le reste est signalé.
  codeLibre(html: string, id: string): Bloc[] {
    const cadres = [...html.matchAll(/<iframe\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)].map((m) => decoder(m[1]).replace(/^\/\//, 'https://')).filter((u) => lireVideo(u));
    const reste = html.replace(/<!--[\s\S]*?-->|<style\b[\s\S]*?<\/style\s*>|<iframe\b[\s\S]*?<\/iframe\s*>/gi, '').trim();
    if (/<script\b|<iframe\b|<form\b/i.test(reste) || (!cadres.length && reste && !texteDe(reste))) this.carnet.noter('code');
    else if (reste && texteDe(reste)) {
      this.carnet.noter('code');
      const md = this.markdown(reste);
      if (md) return [...cadres.map((url) => ({ id: idBloc(), type: 'video', url }) as Bloc), ...couper(md).map((x) => ({ id: idBloc(), type: 'text', md: x, size: 'md', align: 'left', muted: false }) as Bloc)];
    }
    return cadres.map((url, i) => ({ id: i ? idBloc() : id, type: 'video', url }));
  }

  // ── Formulaires et boutons ──
  champ(e: Obj): Bloc[] {
    const slug = texte(e.slug) ?? 'email';
    if (this.ctx.genre === 'checkout') { if (!CHAMPS_DE_COMMANDE.has(slug)) this.carnet.noter('champ_commande', this.ligne(e.placeholder, 80) || slug); return []; }
    const name = CHAMPS_DE_BASE[slug] ?? this.ctx.champs.get(slug);
    if (!name) { this.carnet.noter('champ_formulaire', this.ligne(e.placeholder, 80) || slug); return []; }
    if (!this.champs.some((c) => c.name === name)) {
      this.champs.push({ name, label: this.ligne(e.placeholder, 80).replace(/[.…:]+$/, '').trim() || (LIBELLES[name] ?? slug.replace(/_/g, ' ')), required: name === 'email' || e.optional !== true, country: '' });
    }
    return [];
  }

  inscription(bouton: string, note: string, titre = ''): BlocInscription {
    const fields = this.champs.length ? this.champs : [{ name: 'email', label: 'Email', required: true, country: '' }];
    const accord = [note, ...this.accords].filter(Boolean).join(' ').slice(0, 600);
    this.champs = [];
    this.accords = [];
    return { id: idBloc(), type: 'optin', title: titre, fields, button: bouton || 'Sign up', note: accord || NOTE_INSCRIPTION, sms_text: '', look: 'card' };
  }

  // Où mène le visiteur après le formulaire : le premier bouton qui le dit décide pour l'étape.
  apresFormulaire(e: Obj): void {
    if (this.suite) return;
    const url = e.redirectionType === 'customUrl' ? adresseSure(this.lien(e.urlRedirect)) : null;
    this.suite = url ? { after_optin: 'url', redirect_url: url } : e.redirectionType === 'none' ? { after_optin: 'message', message: 'Thank you, you’re signed up.' } : { after_optin: 'next' };
  }

  bouton(e: Obj, ou: Ou): Bloc[] {
    const label = this.ligne(e.text, LIMITES.libelle), note = this.ligne(e.subText, 200);
    const c = couleurVue(e.background, this.fond) ?? couleurVue(e.backgroundColor, this.fond);
    if (c && c !== this.fond) this.boutons.set(c, (this.boutons.get(c) ?? 0) + 1);
    if (e.action === 'sendForm') {
      if (this.ctx.genre === 'checkout') return this.bonDeCommande(label);
      this.apresFormulaire(e);
      return [this.inscription(label, note)];
    }
    if (e.action === 'showPopup') {
      if (this.un(e.popup)) return this.popup(String(e.popup), label, ou);
      this.carnet.noter('bouton_lien', label || undefined);
    }
    const bloc = (d: { action: 'next' | 'url'; url: string }): Bloc[] => [{
      id: idBloc(), type: 'button', label: label || 'Continue', note, ...d, step: '', size: (nombre(e.textFontSize) ?? 18) >= 18 ? 'lg' : 'md', full: e.width === '100%', align: e.alignSelf === undefined ? 'center' : alignDe(e.alignSelf), look: 'solid',
    }];
    if (e.action === 'openUrl' || (e.redirectionType === 'customUrl' && texte(e.urlRedirect))) {
      const brut = texte(e.action === 'openUrl' ? e.linkUrl : e.urlRedirect);
      const url = adresseSure(this.lien(brut));
      if (url) return bloc({ action: 'url', url });
      // « #section » : un bouton qui descendait dans la page.
      this.carnet.noter(brut?.startsWith('#') ? 'bouton_ancre' : 'bouton_lien', label || undefined);
    }
    return bloc({ action: 'next', url: '' });
  }

  // Le bouton qui ouvrait une fenêtre laisse sa place à ce qu'elle contenait : le formulaire est alors dans la page.
  popup(id: string, label: string, ou: Ou): Bloc[] {
    const p = this.un(id);
    if (!p || this.popups.has(`ici:${id}`)) return [];
    this.popups.add(id);
    this.popups.add(`ici:${id}`);
    const [champs, accords] = [this.champs, this.accords];
    this.champs = []; this.accords = [];
    const dedans = this.blocs(this.enfants(p), ou);
    this.champs = champs; this.accords = accords;
    this.popups.delete(`ici:${id}`);
    this.carnet.noter('fenetre', label || undefined);
    return dedans.flatMap((b) => (b.type === 'section' ? b.blocks : [b]));
  }

  bonDeCommande(label: string): Bloc[] {
    if (this.ctx.genre !== 'checkout' || this.caisse) return [];
    this.caisse = true;
    return [{ id: idBloc(), type: 'checkout', button: label || 'Complete my order' }];
  }

  oui(): Bloc[] {
    if ((this.ctx.genre !== 'upsell' && this.ctx.genre !== 'downsell') || this.offre) return [];
    this.offre = true;
    const mots = (t: string) => this.ligne(Object.values(this.entites).filter(estObj).find((x) => x.type === t && texte(x.text))?.text, LIMITES.libelle);
    return [{ id: idBloc(), type: 'offer', yes: mots('UpsellAgreeButton') || 'Yes, add this to my order', no: mots('UpsellDisagreeButton') || 'No thanks' }];
  }

  questions(e: Obj, ou: Ou): Bloc[] {
    const items = this.enfants(e).map((i) => ({ q: this.ligne(i.title, 300), a: this.enMarkdown(this.blocs(this.enfants(i), { ...ou, colonnes: true })).slice(0, 5000) })).filter((x) => x.q);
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
        case 'button': return b.action === 'url' ? `[${b.label}](${b.url})` : '';
        case 'video': this.carnet.noter('video_absente', b.url.slice(0, 200)); return '';
        default: return '';
      }
    }).filter(Boolean).join('\n\n');
  }

  rebours(e: Obj): Bloc[] {
    const n = (k: string) => Math.max(0, nombre(e[k]) ?? nombre(estObj(e.delay) ? e.delay[k] : null) ?? 0);
    const date = texte(e.date) ?? texte(e.endDate);
    const fixe = e.countdownType === 'fixed' && date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : '';
    const minutes = Math.round(n('days') * 1440 + n('hours') * 60 + n('minutes') + n('seconds') / 60);
    if (!fixe && !(e.countdownType === 'delay' && minutes > 0)) this.carnet.noter('rebours');
    const fin = e.action === 'redirection' ? adresseSure(this.lien(e.redirectUrl)) : null;
    if (e.action === 'redirection') this.carnet.noter('rebours_fin', fin ?? undefined);
    return [{ id: idBloc(), type: 'countdown', mode: fixe ? 'fixed' : 'visitor', until: fixe, minutes: Math.min(525_600, minutes || 1440), label: '', end: 'zero', message: '', step: '', align: 'center' }];
  }
}

// Dans une colonne, ni colonnes ni section.
function aPlat(blocs: Bloc[]): Bloc[] {
  return blocs.flatMap((b) => (b.type === 'columns' ? b.cols.flatMap(aPlat) : b.type === 'section' ? aPlat(b.blocks) : [b]));
}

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

const plusFrequent = (m: Map<string, number>): string | null => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

export function traduirePage(etat: Obj, ctx: ContextePage): PageTraduite {
  const t = new Traducteur(etat, ctx);
  const page = etat.page as Obj;
  const racines = Object.values(t.entites).filter((e): e is Obj => estObj(e) && !texte(e.parentId));
  const corps = racines.find((e) => e.type === 'Body');
  t.fond = couleurVue(corps?.backgroundColor) ?? STYLE_DEFAUT.background;
  const ou: Ou = { colonnes: false, largeur: 1000 };
  let blocks = corps ? t.blocs(t.enfants(corps), ou) : [];

  // Une fenêtre qui s'ouvrait seule, avec un formulaire : sans elle, la page n'inscrirait personne.
  const formulaire = (b: Bloc[]): boolean => JSON.stringify(b).includes('"type":"optin"');
  for (const p of racines.filter((e) => e.type === 'Popup' && !t.popups.has(String(e.id)))) {
    if (!t.porteQuelqueChose(p)) continue;
    if ((p.openAutomatically === true || p.openOnExit === true || !formulaire(blocks)) && ctx.genre === 'optin') blocks = blocks.concat(t.popup(String(p.id), texte(p.title) ?? '', ou));
    else if (p.openAutomatically === true || p.openOnExit === true) t.carnet.noter('fenetre_perdue', texte(p.title) ?? undefined);
  }
  if (t.champs.length && ctx.genre !== 'checkout') blocks.push(t.inscription('', ''));
  // Le bouton qui encaisse manque : une page de commande ou une offre ne sert à rien sans lui.
  if (ctx.genre === 'checkout' && !t.caisse) blocks.push(...t.bonDeCommande(''));
  if ((ctx.genre === 'upsell' || ctx.genre === 'downsell') && !t.offre) blocks.push(...t.oui());

  const police = plusFrequent(t.polices) ?? (estObj(page.globalSettings) ? texte(page.globalSettings.fontFamily) : null) ?? '';
  const style: StylePage = { ...STYLE_DEFAUT, accent: plusFrequent(t.boutons) ?? STYLE_DEFAUT.accent, background: t.fond, font: RONDE.test(police) ? 'rounded' : SERIF.test(police) && !/sans/i.test(police) ? 'serif' : 'system' };
  const { page: lue, problemes } = lirePage({ blocks, style });
  for (const p of problemes) t.carnet.noter('page_coupee', p.message);

  const seo = estObj(page.seo) ? page.seo : {};
  const offre = estObj(etat.payment) ? lireOffre(etat.payment.offer) : null;
  return {
    blocks: lue.blocks, style: lue.style, notes: t.carnet.notes(), prix: objets(offre?.pricePlans).map((p) => ident(p.id)).filter((x): x is string => x !== null),
    reglages: {
      seo_title: t.ligne(seo.title, 120), seo_description: t.ligne(seo.description, 300), indexable: seo.index === true,
      ...(formulaire(lue.blocks) ? t.suite ?? { after_optin: 'next' as const } : {}),
    },
  };
}

function lireOffre(v: unknown): Obj | null {
  if (estObj(v)) return v;
  if (typeof v !== 'string') return null;
  try { const o = JSON.parse(v) as unknown; return estObj(o) ? o : null; } catch { return null; }
}
