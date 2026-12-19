// Le plan du site pour les moteurs de recherche : la page d'accueil et les pages de tunnel ouvertes à l'indexation.
import type { MetadataRoute } from 'next';
import { marque, vente } from '@/lib/marque';
import { siteUrl } from '@/lib/config';
import { pagesIndexables } from '@/lib/studio/tunnels/publique';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [m, v, pages] = await Promise.all([marque(), vente(), pagesIndexables()]);
  return [
    ...(m.indexer && v.active ? [{ url: `${siteUrl()}/`, changeFrequency: 'weekly' as const, priority: 1 }] : []),
    ...pages.map((p) => ({ url: `${siteUrl()}${p.chemin}`, lastModified: p.maj })),
  ];
}
