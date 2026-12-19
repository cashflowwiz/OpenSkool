// Un lien suivi d'un e-mail : le clic est noté, puis la personne va où le lien menait. L'adresse est signée avec le
// message : changée, elle ne mène nulle part.
import { verifierLien } from '@/lib/studio/messages/liens';
import { noterClic } from '@/lib/studio/messages/suivi';

type Ctx = { params: Promise<{ message: string; signature: string }> };
const SANS_CACHE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };

async function destination(req: Request, { params }: Ctx): Promise<{ message: string; url: string } | null> {
  const { message, signature } = await params;
  const url = new URL(req.url).searchParams.get('u') ?? '';
  return /^https?:\/\//i.test(url) && verifierLien(message, signature, url) ? { message, url } : null;
}
const versLa = (url: string) => new Response(null, { status: 302, headers: { ...SANS_CACHE, Location: url } });
const nullePart = () => new Response('This link is not valid.', { status: 404, headers: { ...SANS_CACHE, 'Content-Type': 'text/plain; charset=utf-8' } });

export async function GET(req: Request, ctx: Ctx) {
  const d = await destination(req, ctx);
  if (!d) return nullePart();
  // Le compteur ne doit jamais empêcher la personne d'arriver.
  await noterClic(d.message, d.url).catch((e) => console.error('[clic]', e));
  return versLa(d.url);
}
// Les robots qui vérifient un lien sans l'ouvrir ne comptent pas.
export async function HEAD(req: Request, ctx: Ctx) {
  const d = await destination(req, ctx);
  return d ? versLa(d.url) : nullePart();
}
