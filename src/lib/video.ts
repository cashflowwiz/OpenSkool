// Les vidéos des leçons : Vimeo (et YouTube en secours). Seules ces adresses d'intégration sont
// produites : aucune adresse saisie n'est mise telle quelle dans un cadre de la page.
export interface Video { fournisseur: 'vimeo' | 'youtube'; embed: string }

export function lireVideo(brut: string | null | undefined): Video | null {
  if (!brut) return null;
  let u: URL;
  try { u = new URL(brut.trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const hote = u.hostname.replace(/^www\./, '');
  if (hote === 'vimeo.com' || hote === 'player.vimeo.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    const i = parts.findIndex((p) => /^\d{5,12}$/.test(p));
    if (i < 0) return null;
    const id = parts[i];
    const hash = u.searchParams.get('h') ?? (parts[i + 1] && /^[0-9a-f]{6,20}$/i.test(parts[i + 1]) ? parts[i + 1] : null);
    const p = new URLSearchParams({ dnt: '1', title: '0', byline: '0', portrait: '0' });
    if (hash && /^[0-9a-f]{6,20}$/i.test(hash)) p.set('h', hash);
    return { fournisseur: 'vimeo', embed: `https://player.vimeo.com/video/${id}?${p}` };
  }
  let id: string | null = null;
  if (hote === 'youtu.be') id = u.pathname.slice(1);
  else if (hote === 'youtube.com' || hote === 'm.youtube.com') {
    id = u.searchParams.get('v') ?? (u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ?? null);
  }
  if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) return { fournisseur: 'youtube', embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
  return null;
}
