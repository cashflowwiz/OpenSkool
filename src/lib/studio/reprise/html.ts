// Du HTML écrit ailleurs (un texte de page, un e-mail) vers notre Markdown. Le HTML n'est jamais gardé ni affiché : on
// n'en lit que le texte, les titres, les listes, le gras, l'italique, les liens et les images ; tout le reste tombe.
// Sans import serveur : les essais le lisent directement.

// ── Lire ────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Balise { nom: string; attrs: Record<string, string>; enfants: Noeud[] }
export type Noeud = string | Balise;

const VIDES = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const MUETTES = new Set(['script', 'style', 'title', 'head', 'noscript', 'template', 'svg', 'iframe', 'object', 'select', 'textarea']);
const NOMMEES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', bull: '•', middot: '·', deg: '°',
  euro: '€', pound: '£', yen: '¥', cent: '¢', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷', plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', check: '✓', iexcl: '¡', iquest: '¿', sect: '§', para: '¶', ordm: 'º', ordf: 'ª',
};
// Les lettres accentuées : « eacute » est un e et un accent aigu.
const ACCENTS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', cedil: '\u0327', caron: '\u030c' };
const LIGATURES: Record<string, string> = { szlig: 'ß', aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ', oslash: 'ø', Oslash: 'Ø' };

export function decoder(s: string): string {
  // Sans point-virgule, un nom suivi de « = » est un paramètre d'adresse (« ?a=1&copy=2 »), pas un signe.
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,12}(?![a-z0-9=]));?/gi, (tout, e: string) => {
    if (e[0] === '#') {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 8 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
    }
    const simple = NOMMEES[e] ?? NOMMEES[e.toLowerCase()] ?? LIGATURES[e];
    if (simple !== undefined) return simple;
    const m = /^([A-Za-z])(grave|acute|circ|tilde|uml|ring|cedil|caron)$/.exec(e);
    return m ? (m[1] + ACCENTS[m[2]]).normalize('NFC') : tout;
  });
}

function lireAttributs(s: string): Record<string, string> {
  const a: Record<string, string> = {};
  for (const m of s.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const nom = m[1].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(a, nom)) a[nom] = decoder(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return a;
}

/** Un arbre tolérant : une balise jamais fermée ou fermée deux fois ne casse rien. */
export function lireHtml(html: string): Noeud[] {
  const racine: Balise = { nom: '', attrs: {}, enfants: [] };
  const pile = [racine];
  const ici = () => pile[pile.length - 1];
  const jeton = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g;
  let fin = 0;
  const ecrire = (s: string) => { if (s) ici().enfants.push(decoder(s)); };
  for (let m = jeton.exec(html); m; m = jeton.exec(html)) {
    ecrire(html.slice(fin, m.index));
    fin = jeton.lastIndex;
    if (!m[2]) continue;
    const nom = m[2].toLowerCase();
    if (m[1]) {
      const i = pile.map((b) => b.nom).lastIndexOf(nom);
      if (i > 0) pile.length = i;
      continue;
    }
    if (MUETTES.has(nom)) {
      const ferme = new RegExp(`</${nom}\\s*>`, 'gi');
      ferme.lastIndex = fin;
      const f = ferme.exec(html);
      if (!/\/\s*$/.test(m[3])) fin = jeton.lastIndex = f ? ferme.lastIndex : html.length;
      continue;
    }
    // Un élément de liste ou un paragraphe ouvert se ferme quand le suivant s'ouvre.
    if ((nom === 'li' || nom === 'p') && ici().nom === nom) pile.pop();
    const b: Balise = { nom, attrs: lireAttributs(m[3]), enfants: [] };
    ici().enfants.push(b);
    if (!VIDES.has(nom) && !/\/\s*$/.test(m[3]) && pile.length < 200) pile.push(b);
  }
  ecrire(html.slice(fin));
  return racine.enfants;
}

/** Le texte seul, sur une ligne. */
export function texteDe(html: string): string {
  const dire = (n: Noeud): string => (typeof n === 'string' ? n : n.nom === 'br' ? ' ' : `${n.enfants.map(dire).join('')}${BLOCS.has(n.nom) ? ' ' : ''}`);
  return lireHtml(html).map(dire).join('').replace(/[\s\u00a0\u200b\ufeff]+/g, ' ').trim();
}

// ── Écrire en Markdown ──────────────────────────────────────────────────────────────────────────────────────
const BLOCS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'figcaption', 'center', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'pre', 'form', 'fieldset', 'address', 'body', 'html', 'caption', 'nav']);

export interface Options {
  /** Une adresse du texte : celle à écrire, ou null pour ne garder que les mots. */
  lien?: (url: string) => string | null;
  image?: (url: string) => string | null;
  /** Un morceau de texte, avant qu'il soit protégé : les champs personnels y prennent notre écriture. */
  champs?: (texte: string) => string;
  /** Le niveau du premier titre (1 par défaut). */
  titreMin?: number;
  /** Un lien habillé en bouton devient un bouton ([texte](adresse "button"), compris des e-mails). */
  boutons?: boolean;
  /** Un tableau de valeurs reste un tableau. Pas dans un e-mail : là, un tableau ne sert qu'à placer des blocs. */
  tableaux?: boolean;
}

/** Un bout de ligne : du texte avec sa mise en forme, une image, ou un retour à la ligne. */
interface Bout { t: string; gras: boolean; ital: boolean; barre: boolean; lien: string | null; bouton?: boolean; image?: string }
type Style = Omit<Bout, 't' | 'image'>;

// Nos champs personnels ({{first_name|there}}) traversent la protection sans être touchés.
const CHAMP = /\{\{\s*[a-zA-Z][a-zA-Z0-9_]{0,39}\s*(?:\|[^{}]*)?\}\}/g;
const MOT = /[\p{L}\p{N}]/u;

// Ce que Markdown prendrait pour de la mise en forme, dans un texte qui n'en demande pas.
function proteger(s: string): string {
  let sortie = '', fin = 0;
  const un = (x: string) => x.replace(/[\\`*]/g, '\\$&').replace(/~~/g, '\\~\\~').replace(/(^|[^\p{L}\p{N}_])(_+)(?=\S)|(\S)(_+)(?=$|[^\p{L}\p{N}_])/gu, (t) => t.replace(/_/g, '\\_'))
    .replace(/\[(?=[^\]]*\]\()/g, '\\[').replace(/<(?=[a-zA-Z/!?])/g, '\\<').replace(/&(?=#?\w+;)/g, '\\&');
  for (const m of s.matchAll(CHAMP)) { sortie += un(s.slice(fin, m.index)) + m[0]; fin = m.index + m[0].length; }
  return sortie + un(s.slice(fin));
}
// En début de ligne, un dièse, un tiret ou « 1. » feraient un titre ou une liste.
const debutDeLigne = (s: string): string => s.replace(/^(\s{0,3})(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|\+\+\+|=+\s*$|-{3,}\s*$)/, '$1\\$2').replace(/^(\s{0,3}\d{1,9})([.)])(?=\s|$)/, '$1\\$2');

/** Une adresse comme la personne voulait l'écrire : « http:// » devient https, « www.exemple.com » et un e-mail nu trouvent leur début. */
export const adresseEntiere = (u: string): string => u.trim().replace(/^(http:)?\/\/(?=\w)/i, 'https://').replace(/^www\.(?=[^\s/]+\.)/i, 'https://www.').replace(/^[^\s@/:?#{}]+@[^\s@/:?#{}]+\.[a-z]{2,}$/i, 'mailto:$&');

function adressePropre(u: string): string { return u.trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E'); }

function styleDe(b: Balise, s: Style, o: Options): Style {
  const css = b.attrs.style ?? '';
  const n = { ...s };
  if (b.nom === 'b' || b.nom === 'strong' || /font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(css)) n.gras = true;
  else if (/font-weight\s*:\s*(normal|[1-4]00)/i.test(css)) n.gras = false;
  if (b.nom === 'i' || b.nom === 'em' || /font-style\s*:\s*italic/i.test(css)) n.ital = true;
  if (b.nom === 's' || b.nom === 'del' || b.nom === 'strike' || /text-decoration[^;]*line-through/i.test(css)) n.barre = true;
  if (b.nom === 'a' && b.attrs.href?.trim()) {
    n.lien = (o.lien ?? ((u: string) => u))(b.attrs.href.trim());
    n.bouton = o.boutons === true && /background(-color)?\s*:(?!\s*(transparent|none|inherit|initial|unset|#fff\b|#ffffff|white\b|rgba\([^)]*,\s*0(\.0+)?\s*\)))/i.test(css) && /padding|display\s*:\s*(inline-)?block/i.test(css);
  }
  return n;
}

const cachee = (b: Balise): boolean => /display\s*:\s*none/i.test(b.attrs.style ?? '') || 'hidden' in b.attrs;

// Une image de suivi ou d'espacement ne dit rien.
function imageDe(b: Balise, o: Options): { url: string; alt: string } | null {
  const petit = (v: string | undefined) => v !== undefined && /^\d+(px)?$/.test(v.trim()) && parseInt(v, 10) <= 3;
  if (petit(b.attrs.width) || petit(b.attrs.height) || !b.attrs.src?.trim()) return null;
  const url = (o.image ?? ((u: string) => u))(b.attrs.src.trim());
  return url ? { url, alt: (b.attrs.alt ?? '').replace(/[\r\n[\]]+/g, ' ').trim().slice(0, 300) } : null;
}

function boutsDe(n: Noeud, s: Style, o: Options, v: Bout[]): void {
  if (typeof n === 'string') {
    const t = (o.champs ? o.champs(n) : n).replace(/[\u200b\ufeff]/g, '').replace(/[\s\u00a0]+/g, ' ');
    if (t) v.push({ t, ...s });
    return;
  }
  if (cachee(n)) return;
  if (n.nom === 'br') { v.push({ t: '\n', gras: false, ital: false, barre: false, lien: null }); return; }
  if (n.nom === 'img') { const i = imageDe(n, o); if (i) v.push({ t: i.alt, ...s, image: i.url }); return; }
  const dedans = styleDe(n, s, o);
  // Une cellule ou un bloc dans une ligne : ses mots ne se collent pas aux voisins.
  if (BLOCS.has(n.nom) && v.length) v.push({ t: ' ', ...s, lien: null });
  for (const e of n.enfants) boutsDe(e, dedans, o, v);
}

const pareil = (a: Bout, b: Bout, k: readonly (keyof Style)[]): boolean => k.every((x) => a[x] === b[x]);

// Les marques se collent aux mots (« **mot** », jamais « ** mot ** »), et une ponctuation collée à une lettre sort du gras.
function marquer(t: string, marque: string, avant: string, apres: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!;
  let [, g, mot, d] = m;
  if (!mot) return t;
  if (!g && MOT.test(avant)) { const p = /^[^\p{L}\p{N}\\[]+/u.exec(mot); if (p) { g = p[0]; mot = mot.slice(p[0].length); } }
  if (!d && MOT.test(apres)) { let i = mot.length; while (i > 0 && !/[\p{L}\p{N})\]]/u.test(mot[i - 1])) i--; d = mot.slice(i); mot = mot.slice(0, i); }
  return mot ? `${g}${marque}${mot}${marque}${d}` : `${g}${d}`;
}

function ligneMarkdown(bouts: Bout[], o: { titre?: boolean } = {}): string {
  // 1. Les espaces en trop, puis les bouts de même forme réunis.
  const v: Bout[] = [];
  for (const b of bouts) {
    const p = v[v.length - 1];
    let t = b.t;
    if (!b.image && t !== '\n') {
      if ((!p || p.t.endsWith(' ') || p.t === '\n') && !p?.image) t = t.replace(/^ +/, '');
      if (!t) continue;
    }
    if (t === '\n' && p && !p.image) p.t = p.t.replace(/ +$/, '');
    if (p && !p.image && !b.image && p.t !== '\n' && t !== '\n' && pareil(p, b, ['gras', 'ital', 'barre', 'lien'])) p.t += t;
    else v.push({ ...b, t });
  }
  while (v.length && !v[0].image && !v[0].t.trim()) v.shift();
  while (v.length && !v[v.length - 1].image && !v[v.length - 1].t.trim()) v.pop();
  if (v.length && !v[v.length - 1].image) v[v.length - 1].t = v[v.length - 1].t.trimEnd();

  // 2. Les mises en forme, puis les liens autour de ce qu'ils couvrent.
  const voisin = (i: number, cote: 'avant' | 'apres'): string => { const b = v[i]; return !b || b.image ? '' : cote === 'avant' ? b.t.slice(-1) : b.t.slice(0, 1); };
  const ecrits = v.map((b, i) => {
    if (b.image) return `![${proteger(b.t)}](${adressePropre(b.image)})`;
    if (b.t === '\n') return o.titre ? ' ' : '\n';
    let t = proteger(b.t);
    const a = voisin(i - 1, 'avant'), p = voisin(i + 1, 'apres');
    if (b.barre) t = marquer(t, '~~', a, p);
    if (b.ital) t = marquer(t, '*', a, p);
    if (b.gras && !o.titre) t = marquer(t, '**', a, p);
    return t;
  });
  // Toute la ligne est un bouton : son texte nu, puis le titre qui le dit.
  if (v.length && v.every((b) => b.bouton && b.lien === v[0].lien && !b.image)) {
    const mots = v.map((b) => (b.t === '\n' ? ' ' : proteger(b.t))).join('').trim();
    if (mots) return `[${mots}](${adressePropre(v[0].lien!)} "button")`;
  }
  let sortie = '';
  for (let i = 0; i < v.length;) {
    const lien = v[i].lien;
    let j = i;
    while (j < v.length && v[j].lien === lien && (lien !== null || j === i)) j++;
    const mots = ecrits.slice(i, j).join('');
    if (lien && mots.trim()) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(mots)!;
      sortie += `${m[1]}[${m[2].replace(/\n/g, ' ')}](${adressePropre(lien)})${m[3]}`;
    } else sortie += mots;
    i = j;
  }
  return sortie.split('\n').map((l) => debutDeLigne(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const NU: Style = { gras: false, ital: false, barre: false, lien: null };
const aDesBlocs = (n: Noeud): boolean => typeof n !== 'string' && (BLOCS.has(n.nom) || n.enfants.some(aDesBlocs));

// Des lignes de même longueur et des cellules courtes : un tableau de valeurs. null pour le reste, lu bloc par bloc.
function tableau(b: Balise, s: Style, o: Options): string[] | null {
  const rangs: string[][] = [], legende: string[] = [];
  const mots = (n: Balise): string => { const v: Bout[] = []; for (const e of n.enfants) boutsDe(e, { ...styleDe(n, s, o), gras: false }, o, v); return ligneMarkdown(v).replace(/\s*\n\s*/g, ' '); };
  const lire = (n: Noeud): boolean => {
    if (typeof n === 'string' || cachee(n)) return true;
    if (n.nom === 'table') return false; // un tableau dans un tableau : de la mise en page
    if (n.nom === 'caption') { const t = mots(n); if (t) legende.push(t); return true; }
    if (n.nom !== 'tr') return n.enfants.every(lire);
    const cases: string[] = [];
    for (const c of n.enfants) {
      if (typeof c === 'string' || (c.nom !== 'td' && c.nom !== 'th')) continue;
      if (!c.enfants.every(sansTable)) return false;
      const t = mots(c);
      if (t.length > 300) return false;
      cases.push(t.replace(/\|/g, '\\|'), ...Array<string>(Math.min(11, Math.max(0, (Number(c.attrs.colspan) || 1) - 1))).fill(''));
    }
    if (cases.some(Boolean)) rangs.push(cases);
    return true;
  };
  if (!b.enfants.every(lire)) return null;
  const n = Math.max(0, ...rangs.map((r) => r.length));
  if (rangs.length < 2 || n < 2 || n > 12 || rangs.filter((r) => r.length === n).length * 2 < rangs.length) return null;
  const ligne = (r: string[]) => `| ${Array.from({ length: n }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [...legende, [ligne(rangs[0]), `|${' --- |'.repeat(n)}`, ...rangs.slice(1).map(ligne)].join('\n')];
}
const sansTable = (n: Noeud): boolean => typeof n === 'string' || (n.nom !== 'table' && n.enfants.every(sansTable));

function blocsDe(noeuds: Noeud[], s: Style, o: Options, titres: { min: number }): string[] {
  const sortie: string[] = [];
  let attente: Bout[] = [];
  const vider = () => { const l = ligneMarkdown(attente); if (l) sortie.push(l); attente = []; };
  for (const n of noeuds) {
    if (typeof n === 'string' || !aDesBlocs(n)) { boutsDe(n, s, o, attente); continue; }
    if (cachee(n)) continue;
    const dedans = styleDe(n, s, o);
    if (n.nom === 'ul' || n.nom === 'ol') {
      vider();
      let rang = Number(n.attrs.start) || 1;
      const lignes: string[] = [];
      for (const li of n.enfants) {
        if (typeof li === 'string') continue;
        if (li.nom !== 'li') { lignes.push(...blocsDe([li], dedans, o, titres).map((x) => x.replace(/^/gm, '  '))); continue; }
        const marque = n.nom === 'ol' ? `${rang++}. ` : '- ';
        const contenu = blocsDe(li.enfants, styleDe(li, dedans, o), o, titres).join('\n\n');
        if (contenu) lignes.push(marque + contenu.replace(/\n(?=[^\n])/g, `\n${' '.repeat(marque.length)}`));
      }
      if (lignes.length) sortie.push(lignes.join('\n'));
      continue;
    }
    if (/^h[1-6]$/.test(n.nom)) {
      vider();
      const bouts: Bout[] = [];
      for (const e of n.enfants) boutsDe(e, { ...dedans, gras: false }, o, bouts);
      const l = ligneMarkdown(bouts, { titre: true });
      if (l) sortie.push(`${'#'.repeat(Math.min(6, Math.max(titres.min, Number(n.nom[1]))))} ${l.replace(/^\\(?=#)/, '')}`);
      continue;
    }
    if (n.nom === 'hr') { vider(); sortie.push('---'); continue; }
    const t = n.nom === 'table' && o.tableaux ? tableau(n, dedans, o) : null;
    if (t) { vider(); sortie.push(...t); continue; }
    if (n.nom === 'blockquote') {
      vider();
      const c = blocsDe(n.enfants, dedans, o, titres).join('\n\n');
      if (c) sortie.push(c.replace(/^/gm, '> ').replace(/^> $/gm, '>'));
      continue;
    }
    vider();
    sortie.push(...blocsDe(n.enfants, dedans, o, titres));
  }
  vider();
  return sortie;
}

export function htmlVersMarkdown(html: string, o: Options = {}): string {
  return blocsDe(lireHtml(html), NU, o, { min: o.titreMin ?? 1 }).join('\n\n');
}
