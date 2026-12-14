// Le texte sous une leçon, écrit en Markdown par l'administrateur. Le HTML brut est affiché comme du
// texte (jamais interprété), les liens ne mènent qu'en http(s), mailto ou dans l'espace, les images
// ne viennent que d'adresses https : rien ne peut glisser un script dans la page.
import { Marked, type Tokens } from 'marked';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function lienSur(href: string, images = false): string | null {
  const h = href.trim();
  if (!images && (h.startsWith('/') && !h.startsWith('//'))) return h;
  if (!images && /^#[\w-]*$/.test(h)) return h;
  try {
    const u = new URL(h);
    if (u.protocol === 'https:' || (!images && (u.protocol === 'http:' || u.protocol === 'mailto:'))) return u.toString();
  } catch { /* adresse illisible */ }
  return null;
}

const md = new Marked({ gfm: true, breaks: true, async: false });
md.use({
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
  return md.parse(source ?? '') as string;
}
