// Le texte sous une leçon, écrit en Markdown par l'administrateur. Le HTML brut est affiché comme du
// texte (jamais interprété), les liens ne mènent qu'en http(s), mailto ou dans l'espace, les images
// ne viennent que d'adresses https ou de celles déposées sur le site : rien ne peut glisser un script dans la page.
import { Marked, type Tokens } from 'marked';
import { enLettresSimples } from './lettres';
import { IMAGE_SITE } from './studio/tunnels/pages';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function lienSur(href: string, images = false): string | null {
  const h = href.trim();
  if (images ? IMAGE_SITE.test(h) : h.startsWith('/') && !h.startsWith('//')) return h;
  if (!images && /^#[\w-]*$/.test(h)) return h;
  try {
    const u = new URL(h);
    if (u.protocol === 'https:' || (!images && (u.protocol === 'http:' || u.protocol === 'mailto:'))) return u.toString();
  } catch { /* adresse illisible */ }
  return null;
}

const md = new Marked({ gfm: true, breaks: true, async: false });
md.use({
  // Une question à dérouler : « +++ La question » sur une ligne, la réponse dessous, « +++ » seul pour finir.
  extensions: [{
    name: 'derouler',
    level: 'block',
    start(src: string) { return src.match(/^\+\+\+ /m)?.index; },
    tokenizer(src: string) {
      const m = /^\+\+\+ +([^\n]+)\n([\s\S]*?)\n\+\+\+[ \t]*(?:\n+|$)/.exec(src);
      if (!m) return undefined;
      return { type: 'derouler', raw: m[0], titre: this.lexer.inlineTokens(m[1].trim()), tokens: this.lexer.blockTokens(m[2]) };
    },
    renderer(t) {
      return `<details class="derouler"><summary>${this.parser.parseInline(t.titre as Tokens.Generic[])}</summary><div>${this.parser.parse(t.tokens ?? [])}</div></details>\n`;
    },
  }],
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) { return esc(text); },
    link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, { href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const sur = lienSur(href);
      if (!sur) return inner;
      const externe = !sur.startsWith('/') && !sur.startsWith('#');
      return `<a href="${esc(sur)}"${title ? ` title="${esc(title)}"` : ''}${externe ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${inner}</a>`;
    },
    image({ href, title, text }: Tokens.Image) {
      const sur = lienSur(href, true);
      if (!sur) return esc(text);
      return `<img src="${esc(sur)}" alt="${esc(text)}"${title ? ` title="${esc(title)}"` : ''} loading="lazy">`;
    },
  },
});

export function markdownVersHtml(source: string): string {
  // Un tableau plus large que l'écran défile dans sa boîte, jamais la page. Le HTML du texte étant échappé,
  // une balise <table> nue ne vient que d'ici.
  return (md.parse(source ?? '') as string).replace(/<table>\n/g, '<div class="tableau-boite"><table>').replace(/<\/table>\n/g, '</table></div>\n');
}

export interface Partie { cle: string; titre: string; texte: string }

// Un texte découpé par des titres « # … » : chaque partie a son onglet dans la leçon. Moins de deux parties : rien à découper.
export function parties(source: string): Partie[] {
  const sortie: Partie[] = [];
  let code = false;
  for (const ligne of (source ?? '').split(/\r?\n/)) {
    if (/^```/.test(ligne)) code = !code;
    const titre = code ? null : /^# +(.+?)\s*$/.exec(ligne);
    if (titre) {
      const cle = enLettresSimples(titre[1]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      sortie.push({ cle: cle && cle !== 'commentaires' && !sortie.some((x) => x.cle === cle) ? cle : `partie-${sortie.length + 1}`, titre: titre[1], texte: '' });
    } else if (sortie.length) sortie[sortie.length - 1].texte += `${ligne}\n`;
    else if (ligne.trim()) return [];
  }
  return sortie.length > 1 ? sortie : [];
}
