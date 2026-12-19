// Ce que les moteurs de recherche peuvent lire : la page d'accueil, quand elle est publique et que l'admin l'a permis
// (onglet Identité), et les pages de tunnel que leur auteur a ouvertes une par une. Le reste ne l'est jamais.
import type { MetadataRoute } from 'next';
import { marque, vente } from '@/lib/marque';
import { siteUrl } from '@/lib/config';
import { pagesIndexables } from '@/lib/studio/tunnels/publique';

export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [m, v, pages] = await Promise.all([marque(), vente(), pagesIndexables()]);
  const ouvertes = [...(m.indexer && v.active ? ['/$'] : []), ...pages.map((p) => `${p.chemin}$`)];
  if (ouvertes.length === 0) return { rules: { userAgent: '*', disallow: '/' } };
  // Les styles et les images, pour que la page soit lue telle qu'elle s'affiche.
  return { rules: { userAgent: '*', allow: [...ouvertes, '/_next/', '/f/media/'], disallow: '/' }, sitemap: `${siteUrl()}/sitemap.xml` };
}
