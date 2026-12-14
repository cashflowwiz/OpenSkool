// Une pièce jointe de la Communauté, servie aux seuls membres qui voient la publication. Les images s'affichent,
// le reste se télécharge ; aucun contenu n'est exécuté (nosniff, bac à sable).
import { utilisateurCourant } from '@/lib/auth';
import { accesCommunaute, pieceVisible } from '@/lib/communaute';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await utilisateurCourant();
  const { id } = await params;
  if (!u || !UUID.test(id) || !(await accesCommunaute(u))) return new Response(null, { status: 404 });
  const p = await pieceVisible(u, id);
  if (!p) return new Response(null, { status: 404 });
  const image = p.type.startsWith('image/');
  return new Response(new Uint8Array(p.contenu), {
    headers: {
      'Content-Type': p.type,
      'Content-Disposition': `${image ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(p.nom)}`,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
    },
  });
}
