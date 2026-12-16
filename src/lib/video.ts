// Les vidéos des leçons et de la Communauté : YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion,
// Google Drive, Cloudflare Stream, Mux, ou un fichier vidéo en ligne (.mp4, .webm, .mov). Seules les adresses
// d'intégration rebâties ici sont mises dans un cadre de la page : jamais l'adresse saisie telle quelle,
// sauf un fichier vidéo en https, lu par le lecteur du navigateur.
export type Fournisseur = 'youtube' | 'vimeo' | 'wistia' | 'loom' | 'bunny' | 'dailymotion' | 'drive' | 'cloudflare' | 'mux' | 'fichier';
export interface Video { fournisseur: Fournisseur; embed: string; id?: string }

// Les lecteurs dont l'espace sait lire la position pendant la lecture (part de la vidéo regardée).
export const SUIVIS: Fournisseur[] = ['fichier', 'youtube', 'vimeo', 'wistia'];

// Les origines des lecteurs, pour le plein écran (Permissions-Policy de next.config.ts).
export const ORIGINES_LECTEURS = [
  'https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://fast.wistia.net', 'https://www.loom.com',
  'https://iframe.mediadelivery.net', 'https://www.dailymotion.com', 'https://drive.google.com',
  'https://*.cloudflarestream.com', 'https://player.mux.com',
];

const HEX32 = /^[0-9a-f]{32}$/i;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function lireVideo(brut: string | null | undefined): Video | null {
  if (!brut) return null;
  let u: URL;
  try { u = new URL(brut.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const hote = u.hostname.toLowerCase().replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  // Vimeo : vimeo.com/123, vimeo.com/123/abcdef (lien privé), player.vimeo.com/video/123?h=…
  if (hote === 'vimeo.com' || hote === 'player.vimeo.com') {
    const i = parts.findIndex((p) => /^\d{5,12}$/.test(p));
    if (i < 0) return null;
    const hash = u.searchParams.get('h') ?? (parts[i + 1] && /^[0-9a-f]{6,20}$/i.test(parts[i + 1]) ? parts[i + 1] : null);
    const p = new URLSearchParams({ dnt: '1', title: '0', byline: '0', portrait: '0' });
    if (hash && /^[0-9a-f]{6,20}$/i.test(hash)) p.set('h', hash);
    return { fournisseur: 'vimeo', embed: `https://player.vimeo.com/video/${parts[i]}?${p}` };
  }

  // YouTube : watch?v=, youtu.be/, /embed/, /shorts/, /live/
  if (hote === 'youtu.be' || hote === 'youtube.com' || hote === 'm.youtube.com' || hote === 'youtube-nocookie.com') {
    const id = hote === 'youtu.be' ? parts[0] : u.searchParams.get('v') ?? (u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ?? null);
    if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) return { fournisseur: 'youtube', embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0&enablejsapi=1` };
    return null;
  }

  // Wistia : compte.wistia.com/medias/<id>, fast.wistia.net/embed/iframe/<id>, wi.st/medias/<id>
  if (hote.endsWith('.wistia.com') || hote === 'wistia.com' || hote === 'fast.wistia.net' || hote === 'fast.wistia.com' || hote === 'wi.st') {
    const id = u.searchParams.get('wvideo') ?? parts[parts.findIndex((p) => p === 'medias' || p === 'iframe') + 1];
    if (id && /^[a-z0-9]{10}$/i.test(id)) return { fournisseur: 'wistia', embed: `https://fast.wistia.net/embed/iframe/${id}?videoFoam=true`, id };
    return null;
  }

  // Loom : loom.com/share/<id>, loom.com/embed/<id>
  if (hote === 'loom.com') {
    const id = (parts[0] === 'share' || parts[0] === 'embed') ? parts[1] : null;
    if (id && HEX32.test(id)) return { fournisseur: 'loom', embed: `https://www.loom.com/embed/${id}?hide_owner=true&hide_share=true&hide_title=true` };
    return null;
  }

  // Bunny Stream : iframe.mediadelivery.net/embed|play/<bibliothèque>/<guid>, video.bunnycdn.com/play/…
  if (hote === 'iframe.mediadelivery.net' || hote === 'video.bunnycdn.com' || hote === 'player.mediadelivery.net') {
    const i = parts.findIndex((p) => p === 'embed' || p === 'play');
    const [bib, id] = i < 0 ? [] : [parts[i + 1], parts[i + 2]];
    if (bib && /^\d{1,10}$/.test(bib) && id && GUID.test(id)) return { fournisseur: 'bunny', embed: `https://iframe.mediadelivery.net/embed/${bib}/${id}?autoplay=false&preload=true` };
    return null;
  }

  // Dailymotion : dailymotion.com/video/<id>, dai.ly/<id>, dailymotion.com/embed/video/<id>
  if (hote === 'dailymotion.com' || hote === 'dai.ly' || hote === 'geo.dailymotion.com') {
    const id = hote === 'dai.ly' ? parts[0] : u.searchParams.get('video') ?? parts[parts.indexOf('video') + 1];
    if (id && /^[a-z0-9]{5,12}$/i.test(id)) return { fournisseur: 'dailymotion', embed: `https://www.dailymotion.com/embed/video/${id}` };
    return null;
  }

  // Google Drive : drive.google.com/file/d/<id>/view (le fichier partagé « tous ceux qui ont le lien »)
  if (hote === 'drive.google.com') {
    const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : u.searchParams.get('id');
    if (id && /^[A-Za-z0-9_-]{20,80}$/.test(id)) return { fournisseur: 'drive', embed: `https://drive.google.com/file/d/${id}/preview` };
    return null;
  }

  // Cloudflare Stream : customer-<code>.cloudflarestream.com/<id>/watch|iframe
  const cf = hote.match(/^(customer-[a-z0-9]{6,32})\.cloudflarestream\.com$/);
  if (cf) {
    if (parts[0] && HEX32.test(parts[0])) return { fournisseur: 'cloudflare', embed: `https://${cf[1]}.cloudflarestream.com/${parts[0]}/iframe` };
    return null;
  }

  // Mux : player.mux.com/<playback id>, stream.mux.com/<playback id>.m3u8
  if (hote === 'player.mux.com' || hote === 'stream.mux.com') {
    const id = parts[0]?.replace(/\.m3u8$/, '');
    if (id && /^[A-Za-z0-9]{10,80}$/.test(id)) return { fournisseur: 'mux', embed: `https://player.mux.com/${id}` };
    return null;
  }

  // Un fichier vidéo en ligne, lu par le navigateur.
  if (/\.(mp4|webm|mov|m4v)$/i.test(u.pathname)) return { fournisseur: 'fichier', embed: u.toString() };
  return null;
}
