// /f/<tunnel>/<étape> : une page de tunnel.
import PagePublique, { ecranPublic, metaPublique, rechercheDe } from '../../PagePublique';

type P = { params: Promise<{ tunnel: string; etape: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export const generateMetadata = async ({ params }: P) => { const p = await params; return metaPublique(p.tunnel, p.etape); };
export const generateViewport = async ({ params }: P) => { const p = await params; return ecranPublic(p.tunnel, p.etape); };

export default async function Etape({ params, searchParams }: P) {
  const p = await params;
  return <PagePublique tunnel={p.tunnel} etape={p.etape} recherche={rechercheDe(await searchParams)} />;
}
