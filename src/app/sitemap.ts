// Le plan du site pour les moteurs de recherche : la page de vente, quand elle est publique et indexable.
import type { MetadataRoute } from 'next';
import { marque, vente } from '@/lib/marque';
import { siteUrl } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [m, v] = await Promise.all([marque(), vente()]);
  return m.indexer && v.active ? [{ url: `${siteUrl()}/`, changeFrequency: 'weekly', priority: 1 }] : [];
}
