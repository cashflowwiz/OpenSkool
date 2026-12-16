// Le pied de page de l'espace membre : les liens de la marque (réseaux, site), sur une ligne, et l'adresse du
// service client, réglés dans l'admin (onglet Marque). L'icône se choisit d'après l'adresse du lien.
import { marque } from '@/lib/marque';

const s = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true } as const;
const trait = { ...s, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ICONES: [RegExp, React.ReactNode][] = [
  [/(^|\.)(x|twitter)\.com$/, <svg key="x" {...s}><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z" /></svg>],
  [/(^|\.)(youtube\.com|youtu\.be)$/, <svg key="yt" {...s}><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15V9l5.8 3-5.8 3z" /></svg>],
  [/(^|\.)instagram\.com$/, <svg key="ig" {...trait}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".6" fill="currentColor" /></svg>],
  [/(^|\.)substack\.com$/, <svg key="ss" {...s}><path d="M4 3h16v2.6H4V3zm0 4.8h16v2.6H4V7.8zM4 12.6h16V22l-8-4.5L4 22v-9.4z" /></svg>],
  [/(^|\.)linkedin\.com$/, <svg key="li" {...s}><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.5h4V21H3V9.5zm6.5 0h3.8v1.6h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6V21h-4v-5.1c0-1.2 0-2.8-1.7-2.8s-2 1.3-2 2.7V21h-4V9.5z" /></svg>],
  [/(^|\.)(t\.me|telegram\.me)$/, <svg key="tg" {...s}><path d="M21.9 4.3l-3.2 15.1c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.5 2.9c.9-.3 1.7.2 1.4 1.4z" /></svg>],
  [/(^|\.)tiktok\.com$/, <svg key="tt" {...s}><path d="M16.6 3c.4 2.3 1.9 3.8 4.2 4v3.2c-1.5.1-2.9-.4-4.2-1.2v6.3A6.3 6.3 0 1 1 10.3 9v3.3a3 3 0 1 0 3 3V3h3.3z" /></svg>],
];
const GLOBE = <svg {...trait}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>;

function icone(url: string): React.ReactNode {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return ICONES.find(([m]) => m.test(h))?.[1] ?? GLOBE;
  } catch {
    return GLOBE;
  }
}

export default async function Pied() {
  const m = await marque();
  if (!m.liens.length && !m.emailSupport) return null;
  return (
    <footer className="pied-page">
      <div className="pied-in">
        {m.liens.length ? (
          <nav className="pied-reseaux" aria-label="Links">
            {m.liens.map((r) => (
              <a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer" aria-label={r.nom} title={r.nom}>{icone(r.url)}</a>
            ))}
          </nav>
        ) : null}
        {m.emailSupport ? <a className="pied-mail" href={`mailto:${m.emailSupport}`}>{m.emailSupport}</a> : null}
      </div>
    </footer>
  );
}
