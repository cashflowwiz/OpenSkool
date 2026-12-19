// Le lien d'un affilié : /a/<code>?to=/f/<tunnel>. Compte le clic, pose le cookie, mène à la page du site demandée.
import { NextResponse } from 'next/server';
import { one, q } from '@/lib/db';
import { EN_PROD, siteUrl } from '@/lib/config';
import { cheminSur, empreinte, ipDe, limiter } from '@/lib/securite';
import { COOKIE_AFFILIE } from '@/lib/studio/affiliation/suivi';
import { lireProgramme } from '@/lib/studio/affiliation/programme';

export const dynamic = 'force-dynamic';
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|headless/i;

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toLowerCase();
  const url = new URL(req.url);
  let vers = cheminSur(url.searchParams.get('to'), '');
  if (!vers || vers.startsWith('/a/')) {
    const f = await one<{ slug: string }>(`select f.slug from funnels f where f.archived_at is null and exists (select 1 from funnel_steps s where s.funnel_id = f.id and s.published) order by (f.goal = 'sell') desc, f.created_at desc limit 1`);
    vers = f ? `/f/${f.slug}` : '/';
  }
  const rep = NextResponse.redirect(new URL(vers, siteUrl()), 302);
  rep.headers.set('Cache-Control', 'no-store');
  const p = await lireProgramme();
  if (!p.actif || !/^[a-z0-9-]{3,40}$/.test(code)) return rep;
  const a = await one<{ id: string }>(`select id from affiliates where code = $1 and status = 'active'`, [code]);
  if (!a) return rep;
  rep.cookies.set(COOKIE_AFFILIE, code, { httpOnly: true, secure: EN_PROD, sameSite: 'lax', path: '/', maxAge: p.jours_cookie * 86400 });
  const ua = req.headers.get('user-agent') ?? '';
  const ip = ipDe(req.headers);
  if (ua && !ROBOT.test(ua) && (await limiter(`affilie-clic:${ip}`, 60, 3600))) {
    const visiteur = empreinte(`${ip}|${ua}|${new Date().toISOString().slice(0, 10)}`).slice(0, 32);
    await q(`insert into affiliate_clicks (affiliate_id, url, visitor) values ($1, $2, $3) on conflict do nothing`, [a.id, vers.slice(0, 300), visiteur]);
  }
  return rep;
}
