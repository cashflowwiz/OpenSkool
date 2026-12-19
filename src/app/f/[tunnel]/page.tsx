// /f/<tunnel> : la première étape publiée.
import PagePublique, { ecranPublic, metaPublique, rechercheDe } from '../PagePublique';

type P = { params: Promise<{ tunnel: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export const generateMetadata = async ({ params }: P) => metaPublique((await params).tunnel, null);
export const generateViewport = async ({ params }: P) => ecranPublic((await params).tunnel, null);

export default async function Tunnel({ params, searchParams }: P) {
  return <PagePublique tunnel={(await params).tunnel} etape={null} recherche={rechercheDe(await searchParams)} />;
}
