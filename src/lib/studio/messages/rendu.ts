// Un e-mail du studio : du Markdown et des variables vers l'objet, le HTML (tableaux et styles en ligne, lisibles dans
// toutes les messageries, clair et sombre) et la version texte. Aucune base de données ici : l'aperçu de l'éditeur et
// l'envoi passent par la même fonction, donc montrent la même chose.
//
// Les valeurs des variables sont posées après le Markdown, à la place de repères : un prénom « **Léa** » ou
// « [clic](https://…) » reste du texte, jamais de la mise en forme ni un lien.
import { Marked, type Token, type Tokens } from 'marked';
import { VARIABLE, remplacer, valeurDe, type Valeurs } from './variables';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const OUVRE = '', FERME = '';
const REPERE = /(\d+)/g;

export interface Rendu { subject: string; html: string; text: string }
export interface AFaire {
  subject: string;
  preview?: string;
  body_md: string;
  valeurs: Valeurs;
  /** Le nom écrit en tête et dans le pied. */
  marque: string;
  /** L'adresse du site, pour les liens qui commencent par « / ». */
  site: string;
  /** Le pied des e-mails de marketing. Absent sur un e-mail de service (reçu, accès). */
  pied?: { adresse: string; desinscription: string } | null;
  /** Transforme chaque lien web du corps (suivi des clics). */
  lien?: (url: string) => string;
  /** Le pixel d'ouverture. */
  pixel?: string | null;
  /** Un aperçu figé en clair ou en sombre ; sans lui, la messagerie choisit. */
  theme?: 'light' | 'dark';
}

// Une adresse permise dans un e-mail : http(s), mailto, tel, ou une page du site.
export function adresseSure(href: string, site: string): string | null {
  const h = href.trim();
  if (h.startsWith('/') && !h.startsWith('//')) return `${site}${h}`;
  try {
    const u = new URL(h);
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol) ? u.toString() : null;
  } catch { return null; }
}

const COULEURS_SOMBRES = `.m-fond{background:#000!important}.m-carte{background:#1c1c1e!important}.m-t,.m-t *{color:#f5f5f7!important}.m-d,.m-d *{color:#a1a1a6!important}.m-b{background:#f5f5f7!important;color:#000!important}.m-b *{color:#000!important}.m-sep{border-color:#3a3a3c!important}.m-code{background:#2c2c2e!important}`;
const P = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:#1d1d1f';

export function rendreEmail(o: AFaire): Rendu {
  // 1. Les variables deviennent des repères.
  const noms: [string, string | undefined][] = [];
  const source = (o.body_md ?? '').replace(/[]/g, '').replace(VARIABLE, (_, nom: string, secours?: string) => `${OUVRE}${noms.push([nom, secours]) - 1}${FERME}`);
  const valeur = (i: string) => { const n = noms[Number(i)]; return n ? valeurDe(n[0], n[1], o.valeurs) : ''; };
  const enTexte = (s: string) => s.replace(REPERE, (_, i) => valeur(i));
  const enHtml = (s: string) => s.replace(REPERE, (_, i) => esc(valeur(i)));
  // Dans une adresse, une valeur est encodée ; si la variable fait toute l'adresse, elle doit être un vrai lien.
  const adresse = (href: string): string | null => {
    let h = href;
    try { h = href.includes('%EE%80%8') ? decodeURI(href) : href; } catch { /* adresse laissée telle quelle */ }
    const seule = /^(\d+)$/.exec(h.trim());
    return adresseSure(seule ? valeur(seule[1]) : h.replace(REPERE, (_, i) => encodeURIComponent(valeur(i))), o.site);
  };
  const propre = `${o.site}/e/`;
  const suivi = (url: string) => (o.lien && /^https?:/.test(url) && !url.startsWith(propre) ? o.lien(url) : url);

  // 2. Le HTML du corps, styles en ligne.
  const md = new Marked({ gfm: true, breaks: true, async: false });
  type Moi = { parser: { parseInline(t: Token[]): string; parse(t: Token[]): string } };
  md.use({
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag) { return esc(text); },
      paragraph(this: Moi, { tokens }: Tokens.Paragraph) {
        const b = boutonSeul(tokens);
        if (b) {
          const url = adresse(b.href);
          if (url) return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td class="m-b" style="background:#111;border-radius:999px"><a class="m-b" href="${esc(suivi(url))}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:600;line-height:1.2;color:#fff;text-decoration:none;border-radius:999px">${this.parser.parseInline(b.tokens)}</a></td></tr></table>`;
        }
        return `<p class="m-t" style="${P}">${this.parser.parseInline(tokens)}</p>`;
      },
      heading(this: Moi, { tokens, depth }: Tokens.Heading) {
        const t = depth <= 1 ? 24 : depth === 2 ? 20 : 17;
        return `<h${Math.min(depth, 3)} class="m-t" style="margin:24px 0 12px;font-size:${t}px;line-height:1.3;font-weight:700;color:#1d1d1f">${this.parser.parseInline(tokens)}</h${Math.min(depth, 3)}>`;
      },
      list(this: Moi, l: Tokens.List) {
        const li = l.items.map((i) => `<li class="m-t" style="margin:0 0 8px;font-size:16px;line-height:1.6;color:#1d1d1f">${this.parser.parse(i.tokens)}</li>`).join('');
        const b = l.ordered ? 'ol' : 'ul';
        return `<${b}${l.ordered && l.start && l.start !== 1 ? ` start="${l.start}"` : ''} style="margin:0 0 16px;padding:0 0 0 24px">${li}</${b}>`;
      },
      blockquote(this: Moi, { tokens }: Tokens.Blockquote) {
        return `<blockquote class="m-sep m-d" style="margin:0 0 16px;padding:2px 0 2px 16px;border-left:3px solid #d2d2d7;color:#6e6e73">${this.parser.parse(tokens)}</blockquote>`;
      },
      checkbox({ checked }: Tokens.Checkbox) { return checked ? '&#9745; ' : '&#9744; '; },
      hr() { return '<hr class="m-sep" style="border:0;border-top:1px solid #e5e5ea;margin:24px 0">'; },
      code({ text }: Tokens.Code) { return `<pre class="m-code m-t" style="margin:0 0 16px;padding:14px 16px;background:#f5f5f7;border-radius:10px;font:14px/1.5 Menlo,Consolas,monospace;white-space:pre-wrap;color:#1d1d1f">${esc(text)}</pre>`; },
      codespan({ text }: Tokens.Codespan) { return `<code class="m-code m-t" style="padding:2px 6px;background:#f5f5f7;border-radius:5px;font:14px Menlo,Consolas,monospace">${esc(text)}</code>`; },
      table(this: Moi, t: Tokens.Table) {
        const cel = (c: Tokens.TableCell, b: string) => `<${b} class="m-t m-sep" align="${c.align ?? 'left'}" style="padding:8px 10px 8px 0;border-bottom:1px solid #e5e5ea;font-size:15px;line-height:1.5;color:#1d1d1f">${this.parser.parseInline(c.tokens)}</${b}>`;
        return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-collapse:collapse"><tr>${t.header.map((c) => cel(c, 'th')).join('')}</tr>${t.rows.map((r) => `<tr>${r.map((c) => cel(c, 'td')).join('')}</tr>`).join('')}</table>`;
      },
      link(this: Moi, { href, tokens }: Tokens.Link) {
        const url = adresse(href);
        const dedans = this.parser.parseInline(tokens);
        return url ? `<a class="m-t" href="${esc(suivi(url))}" style="color:#111;text-decoration:underline">${dedans}</a>` : dedans;
      },
      image({ href, text }: Tokens.Image) {
        const url = adresse(href);
        if (!url || !/^https?:/.test(url)) return esc(text);
        return `<img src="${esc(url)}" alt="${esc(text)}" style="display:block;max-width:100%;height:auto;border-radius:10px;border:0">`;
      },
    },
  });
  const jetons = md.lexer(source);
  const corps = enHtml(md.parser(jetons));

  // 3. Le gabarit.
  const subject = remplacer(o.subject, o.valeurs).replace(/\s+/g, ' ').trim();
  const apercu = remplacer(o.preview ?? '', o.valeurs).trim();
  const styles = o.theme === 'light' ? '' : o.theme === 'dark' ? COULEURS_SOMBRES : `@media (prefers-color-scheme:dark){${COULEURS_SOMBRES}}`;
  const schema = o.theme ?? 'light dark';
  const petit = 'margin:0 0 6px;font-size:13px;line-height:1.5;color:#6e6e73';
  const pied = o.pied
    ? `<tr><td class="m-d" style="padding:20px 12px 0;text-align:center"><p class="m-d" style="${petit}">${esc(o.marque)}<br>${esc(o.pied.adresse).replace(/\s*\n\s*/g, '<br>')}</p><p class="m-d" style="${petit}"><a class="m-d" href="${esc(o.pied.desinscription)}" style="color:#6e6e73;text-decoration:underline">Unsubscribe</a></p></td></tr>`
    : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${schema}"><meta name="supported-color-schemes" content="${schema}"><title>${esc(subject)}</title><style>:root{color-scheme:${schema}}img{max-width:100%}li>p{margin:0!important}blockquote p:last-child{margin-bottom:0!important}${styles}</style></head>
<body class="m-fond" style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%">
${apercu ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(apercu)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>` : ''}<table role="presentation" class="m-fond" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7"><tr><td align="center" style="padding:28px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td class="m-carte" style="background:#fff;border-radius:16px;padding:32px 28px 18px;text-align:left"><p class="m-d" style="margin:0 0 20px;font-size:13px;font-weight:600;color:#6e6e73">${esc(o.marque)}</p>
${corps}</td></tr>
${pied}</table></td></tr></table>${o.pixel ? `<img src="${esc(o.pixel)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">` : ''}
</body></html>`;

  // 4. La version texte : lisible sans mise en forme, adresses entières.
  const texte = enTexte(blocsTexte(jetons, (h) => adresse(h))).trim();
  const text = o.pied
    ? `${texte}\n\n--\n${o.marque}\n${o.pied.adresse}\nUnsubscribe: ${o.pied.desinscription}\n`
    : `${texte}\n\n--\n${o.marque}\n`;
  return { subject, html, text };
}

// Un bouton : un lien seul dans son paragraphe, avec le titre « button » : [Join](https://… "button").
function boutonSeul(tokens: Token[]): Tokens.Link | null {
  const utiles = tokens.filter((t) => !(t.type === 'text' && !t.raw.trim()));
  const l = utiles[0];
  return utiles.length === 1 && l.type === 'link' && (l as Tokens.Link).title === 'button' ? (l as Tokens.Link) : null;
}

type Adresse = (href: string) => string | null;
const desechapper = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[n]!);

function ligneTexte(tokens: Token[] | undefined, a: Adresse): string {
  return (tokens ?? []).map((t): string => {
    switch (t.type) {
      case 'br': return '\n';
      case 'link': {
        const l = t as Tokens.Link;
        const dedans = ligneTexte(l.tokens, a), url = a(l.href);
        return !url || url === dedans || url.replace(/\/$/, '') === dedans || url === `mailto:${dedans}` ? dedans : `${dedans} (${url})`;
      }
      case 'image': return (t as Tokens.Image).text;
      case 'codespan': case 'escape': return desechapper((t as Tokens.Codespan).text);
      default: return 'tokens' in t && t.tokens ? ligneTexte(t.tokens, a) : desechapper((t as { text?: string }).text ?? t.raw);
    }
  }).join('');
}

function blocsTexte(tokens: Token[], a: Adresse): string {
  return tokens.map((t): string => {
    switch (t.type) {
      case 'space': case 'checkbox': return '';
      case 'hr': return '---';
      case 'list': return (t as Tokens.List).items.map((i, n) => `${(t as Tokens.List).ordered ? `${Number((t as Tokens.List).start || 1) + n}.` : '-'} ${i.task ? (i.checked ? '[x] ' : '[ ] ') : ''}${blocsTexte(i.tokens, a).replace(/\n/g, '\n  ')}`).join('\n');
      case 'blockquote': return blocsTexte((t as Tokens.Blockquote).tokens, a).replace(/^/gm, '> ');
      case 'table': return [(t as Tokens.Table).header, ...(t as Tokens.Table).rows].map((r) => r.map((c) => ligneTexte(c.tokens, a)).join(' | ')).join('\n');
      case 'code': return (t as Tokens.Code).text;
      default: return ligneTexte('tokens' in t && t.tokens ? t.tokens : [t], a);
    }
  }).filter(Boolean).join('\n\n');
}
