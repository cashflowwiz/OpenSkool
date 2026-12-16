// La recherche de GIF du champ d'écriture, par Giphy (clé collée dans l'admin, gardée chiffrée, jamais envoyée au navigateur).
import { utilisateurCourant } from '@/lib/auth';
import { accesCommunaute } from '@/lib/communaute';
import { limiter } from '@/lib/securite';
import { lireReglage } from '@/lib/reglages';

export async function GET(req: Request) {
  const u = await utilisateurCourant();
  const cle = await lireReglage('GIPHY_API_KEY');
  if (!u || !cle || !(await accesCommunaute(u))) return Response.json({ gifs: [] }, { status: u ? 200 : 401 });
  if (!(await limiter(`gif:${u.id}`, 60, 60))) return Response.json({ gifs: [] }, { status: 429 });
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 50);
  const p = new URLSearchParams({ api_key: cle, limit: '24', rating: 'pg-13', lang: 'en', bundle: 'messaging_non_clips' });
  if (q) p.set('q', q);
  const r = await fetch(`https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}?${p}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) return Response.json({ gifs: [] });
  const j = await r.json() as { data?: { id: string; title?: string; images?: Record<string, { url?: string; webp?: string }> }[] };
  const gifs = (j.data ?? []).map((g) => ({
    id: g.id,
    apercu: g.images?.fixed_width?.webp ?? g.images?.fixed_width?.url ?? '',
    url: g.images?.downsized_medium?.url ?? g.images?.original?.url ?? '',
    titre: g.title ?? '',
  })).filter((g) => g.apercu && g.url);
  return Response.json({ gifs });
}
