// Ce que les moteurs de recherche peuvent lire : la seule page publique (la page de vente), quand le formateur l'a
// permis dans l'admin (onglet Identité). L'espace des membres, l'admin et les liens à jeton ne le sont jamais.
import type { MetadataRoute } from 'next';
import { marque, vente } from '@/lib/marque';
import { siteUrl } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [m, v] = await Promise.all([marque(), vente()]);
  if (!m.indexer || !v.active) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/$', disallow: '/' }, sitemap: `${siteUrl()}/sitemap.xml` };
}
