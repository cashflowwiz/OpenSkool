// Le rendu d'une page de tunnel. Le même pour la page publique (rendue au serveur) et l'aperçu de l'éditeur (dans le
// navigateur) : seuls changent le contexte et l'enveloppe posée autour de chaque bloc par l'éditeur.
// Chaque adresse repasse par adresseSure() ou imageSure(), chaque texte par React ou par markdownVersHtml().
import type { CSSProperties, ReactNode } from 'react';
import { markdownVersHtml } from '@/lib/markdown';
import { lireVideo } from '@/lib/video';
import {
  adresseSure, ancreDe, encreSur, estSombre, imageSure, personnaliser, personnaliserHtml, seConfond, trouverBloc,
  type Bloc, type BlocCaisse, type BlocOffre, type BlocRecu, type Destination, type Page, type Variables,
} from '@/lib/studio/tunnels/pages';
import type { PrixAffiche } from '@/lib/studio/tunnels/etapes';
import type { Champ } from '@/lib/studio/contacts-outils/champs';
import { Coche, Croix } from '@/components/icones';
import CompteARebours from './CompteARebours';
import FormInscription from './FormInscription';
import './page.css';

export interface ContexteRendu {
  etapeId: string;
  /** Dans l'éditeur : rien ne s'envoie, les blocs vides se montrent, aucun lien ne part. */
  apercu: boolean;
  /** Le chemin de l'étape suivante, null s'il n'y en a pas. */
  suivante: string | null;
  /** Le chemin de chaque étape publiée du tunnel. */
  etapes: Record<string, string>;
  variables: Variables;
  champs: Champ[];
  prix: Record<string, PrixAffiche>;
  /** L'heure du serveur, le premier passage du visiteur, la fin de son offre (ms). */
  maintenant: number;
  debut: number;
  echeance: number | null;
  /** Le bon de commande, les boutons d'offre et la commande payée, rendus par le module Ventes. */
  vente: (b: BlocCaisse | BlocOffre | BlocRecu) => ReactNode;
}
export type Enveloppe = (b: Bloc, contenu: ReactNode) => ReactNode;

const POLICES = {
  system: 'var(--font-display)',
  serif: '"Iowan Old Style", "New York", ui-serif, Georgia, "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Nunito, Quicksand, system-ui, sans-serif',
} as const;
const CORPS = { system: 'var(--font)', serif: POLICES.serif, rounded: POLICES.rounded } as const;
const ARRONDIS = { none: ['0px', '0px'], medium: ['12px', '16px'], large: ['999px', '24px'] } as const;

// L'accent de la page sur ce fond : s'il s'y confond (bouton noir sur section noire), il prend la couleur du texte.
function teinte(accent: string, fond: string): CSSProperties {
  const a = seConfond(accent, fond) ? (estSombre(fond) ? '#ffffff' : '#111111') : accent;
  const encre = encreSur(a);
  return { '--tint': a, '--tint-hover': a, '--tint-ink': a, '--on-tint': encre } as CSSProperties;
}

export default function Rendu({ page, ctx, envelopper }: { page: Page; ctx: ContexteRendu; envelopper?: Enveloppe }) {
  const s = page.style;
  const [champ, carte] = ARRONDIS[s.radius];
  const racine = {
    ...teinte(s.accent, s.background), '--tp-fond': s.background, '--tp-titres': POLICES[s.font], '--tp-corps': CORPS[s.font],
    '--tp-bouton': champ, '--tp-champ': s.radius === 'large' ? '16px' : champ, '--tp-carte': carte,
  } as CSSProperties;
  return (
    <div className="tp" data-place={ctx.apercu ? 'page' : undefined} data-ton={estSombre(s.background) ? 'sombre' : 'clair'} data-largeur={s.width} style={racine}>
      <Blocs blocs={page.blocks} page={page} ctx={ctx} envelopper={envelopper} racine />
    </div>
  );
}

function Blocs({ blocs, page, ctx, envelopper, racine }: { blocs: Bloc[]; page: Page; ctx: ContexteRendu; envelopper?: Enveloppe; racine?: boolean }) {
  return <>{blocs.map((b) => {
    const contenu = <UnBloc b={b} page={page} ctx={ctx} envelopper={envelopper} />;
    // À la racine, un bloc hors section se range dans la colonne centrale de la page.
    const range = racine && b.type !== 'section' ? <div className="tp-rang">{contenu}</div> : contenu;
    return <div key={b.id} id={ancreDe(b.id)} className={`tp-bloc tp-b-${b.type}`}>{envelopper ? envelopper(b, range) : range}</div>;
  })}</>;
}

/** Où mène un bouton ; null : nulle part (dernière étape, étape retirée), et la page publique ne le montre pas. */
function lien(d: Destination, page: Page, ctx: ContexteRendu): { href: string; externe: boolean } | null {
  if (d.action === 'block') return d.block && trouverBloc(page, d.block) ? { href: `#${ancreDe(d.block)}`, externe: false } : null;
  if (d.action === 'url') { const u = adresseSure(d.url); return u ? { href: u, externe: true } : null; }
  const chemin = d.action === 'step' ? ctx.etapes[d.step] : ctx.suivante;
  return chemin ? { href: chemin, externe: false } : null;
}

function Bouton({ d, page, ctx, className, children }: { d: Destination; page: Page; ctx: ContexteRendu; className: string; children: ReactNode }) {
  const l = lien(d, page, ctx);
  if (!l) return ctx.apercu ? <span className={className}>{children}</span> : null;
  return <a className={className} href={l.href} {...(l.externe ? { rel: 'noopener' } : {})}>{children}</a>;
}

function Vide({ children }: { children: ReactNode }) {
  return <div className="tp-vide">{children}</div>;
}

function UnBloc({ b, page, ctx, envelopper }: { b: Bloc; page: Page; ctx: ContexteRendu; envelopper?: Enveloppe }): ReactNode {
  const p = (s: string) => personnaliser(s, ctx.variables);
  switch (b.type) {
    case 'heading': {
      const T = (['h1', 'h2', 'h3'] as const)[b.level - 1];
      if (!b.text && !ctx.apercu) return null;
      return <T className="tp-titre" data-taille={b.size} data-align={b.align}>{p(b.text) || 'Heading'}</T>;
    }
    case 'text':
      if (!b.md) return ctx.apercu ? <Vide>Write your text in the panel.</Vide> : null;
      return <div className="tp-texte" data-taille={b.size} data-align={b.align} data-doux={b.muted || undefined} dangerouslySetInnerHTML={{ __html: personnaliserHtml(markdownVersHtml(b.md), ctx.variables) }} />;
    case 'image': {
      const url = imageSure(b.url);
      if (!url) return ctx.apercu ? <Vide>Add an image in the panel.</Vide> : null;
      const largeur = { width: `${b.width}%`, '--part': b.width } as CSSProperties;
      const img = <img src={url} alt={b.alt} style={largeur} data-rond={b.rounded || undefined} decoding="async" />;
      const u = adresseSure(b.link);
      return <div className="tp-image" data-align={b.align}>{u && !ctx.apercu ? <a href={u} rel="noopener" style={largeur}><img src={url} alt={b.alt} data-rond={b.rounded || undefined} decoding="async" /></a> : img}</div>;
    }
    case 'video': {
      const v = lireVideo(b.url);
      if (!v) return ctx.apercu ? <Vide>Paste your video link in the panel.</Vide> : null;
      return (
        <div className="tp-video">
          {v.fournisseur === 'fichier' ? <video src={v.embed} controls playsInline preload="metadata" />
            : <iframe src={v.embed} title="Video" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />}
        </div>
      );
    }
    case 'button': {
      const bouton = <Bouton d={b} page={page} ctx={ctx} className={`tp-btn${b.look === 'outline' ? ' contour' : ''}${b.size === 'lg' ? ' grand' : ''}${b.full ? ' plein' : ''}`}>{p(b.label) || 'Button'}</Bouton>;
      if (!ctx.apercu && !lien(b, page, ctx)) return null;
      return <div className="tp-agir" data-align={b.align}>{bouton}{b.note ? <small>{p(b.note)}</small> : null}</div>;
    }
    case 'optin': return <FormInscription bloc={b} titre={p(b.title)} bouton={p(b.button) || 'Sign up'} etapeId={ctx.etapeId} champs={ctx.champs} variables={ctx.variables} apercu={ctx.apercu} />;
    case 'checkout': case 'offer': case 'receipt': return <div className="tp-vente">{ctx.vente(b)}</div>;
    case 'countdown': {
      const fin = b.mode === 'fixed' ? Date.parse(b.until) : b.mode === 'deadline' ? ctx.echeance : ctx.debut + b.minutes * 60_000;
      if (!fin || Number.isNaN(fin)) return ctx.apercu ? <Vide>{b.mode === 'fixed' ? 'Choose the end date in the panel.' : 'Turn on the time limit in the funnel’s settings.'}</Vide> : null;
      return <CompteARebours key={`${b.mode}:${fin}`} fin={fin} maintenant={ctx.maintenant} label={p(b.label)} a={b.align} alafin={b.end} message={p(b.message)} vers={b.end === 'step' && !ctx.apercu ? ctx.etapes[b.step] ?? null : null} />;
    }
    case 'bullets': {
      const items = b.items.filter((x) => x.trim());
      if (!items.length) return ctx.apercu ? <Vide>Add the points of your list in the panel.</Vide> : null;
      return (
        <ul className="tp-liste" data-taille={b.size}>
          {items.map((x, i) => <li key={i}><i data-puce={b.icon}>{b.icon === 'check' ? <Coche size={14} /> : b.icon === 'cross' ? <Croix size={14} /> : b.icon === 'number' ? i + 1 : null}</i><span>{p(x)}</span></li>)}
        </ul>
      );
    }
    case 'testimonial': {
      if (!b.quote.trim()) return ctx.apercu ? <Vide>Paste what a customer told you, with their name.</Vide> : null;
      const photo = imageSure(b.photo);
      return (
        <figure className="tp-carte tp-temoin">
          <blockquote>{b.quote.trim()}</blockquote>
          {b.name || photo ? <figcaption>{photo ? <img src={photo} alt="" /> : null}<span><b>{b.name}</b>{b.role ? <small>{b.role}</small> : null}</span></figcaption> : null}
        </figure>
      );
    }
    case 'faq': {
      const items = b.items.filter((x) => x.q.trim());
      if (!items.length) return ctx.apercu ? <Vide>Add your questions and answers in the panel.</Vide> : null;
      return (
        <div className="tp-faq">
          {items.map((x, i) => (
            <details key={i} open={ctx.apercu || undefined}>
              <summary><span>{p(x.q)}</span><i aria-hidden="true" /></summary>
              <div className="tp-texte" dangerouslySetInnerHTML={{ __html: personnaliserHtml(markdownVersHtml(x.a), ctx.variables) }} />
            </details>
          ))}
        </div>
      );
    }
    case 'pricing':
      if (!b.plans.length) return ctx.apercu ? <Vide>Add a plan in the panel.</Vide> : null;
      return (
        <div className="tp-formules" data-n={b.plans.length}>
          {b.plans.map((f, i) => {
            const prix = f.price_id ? ctx.prix[f.price_id] : null;
            return (
              <div key={i} className="tp-carte tp-formule" data-mise={f.featured || undefined}>
                <h3>{p(f.name)}</h3>
                {prix ? <p className="tp-prix"><b>{prix.montant}</b>{prix.rythme ? <span>{prix.rythme}</span> : null}</p> : f.price_text ? <p className="tp-prix"><b>{f.price_text}</b></p> : null}
                {f.note ? <p className="tp-note">{p(f.note)}</p> : null}
                {f.features.some((x) => x.trim()) ? <ul className="tp-liste" data-taille="sm">{f.features.filter((x) => x.trim()).map((x, j) => <li key={j}><i data-puce="check"><Coche size={14} /></i><span>{p(x)}</span></li>)}</ul> : null}
                {f.button ? <Bouton d={f} page={page} ctx={ctx} className={`tp-btn plein${f.featured || b.plans.length === 1 ? '' : ' contour'}`}>{p(f.button)}</Bouton> : null}
              </div>
            );
          })}
        </div>
      );
    case 'columns':
      return (
        <div className="tp-colonnes" data-n={b.cols.length} data-ratio={b.cols.length === 2 ? b.ratio : undefined} data-valign={b.valign}>
          {b.cols.map((c, i) => <div key={i} className="tp-colonne" data-place={ctx.apercu ? `${b.id}:${i}` : undefined}>{c.length ? <Blocs blocs={c} page={page} ctx={ctx} envelopper={envelopper} /> : ctx.apercu ? <Vide>Empty column</Vide> : null}</div>)}
        </div>
      );
    case 'divider': return <hr className="tp-filet" />;
    case 'spacer': return <div style={{ height: b.height }} aria-hidden="true" />;
    case 'section': {
      const fond = b.background || page.style.background;
      return (
        <section className="tp-section" data-marge={b.padding} data-largeur={b.width === 'page' ? undefined : b.width} data-ton={b.background ? (estSombre(fond) ? 'sombre' : 'clair') : undefined}
          style={b.background ? { background: fond, '--tp-fond': fond, ...teinte(page.style.accent, fond) } as CSSProperties : undefined}>
          <div className="tp-dedans" data-place={ctx.apercu ? b.id : undefined}>{b.blocks.length ? <Blocs blocs={b.blocks} page={page} ctx={ctx} envelopper={envelopper} /> : ctx.apercu ? <Vide>Empty section</Vide> : null}</div>
        </section>
      );
    }
  }
}
