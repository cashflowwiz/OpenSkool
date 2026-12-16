// La part de la vidéo d'une leçon regardée par le membre connecté, envoyée par le lecteur (components/LecteurVideo).
// Seul un membre qui a ouvert la leçon (donc qui y a accès) peut noter ses tranches ; elles s'ajoutent aux anciennes.
import { utilisateurCourant } from '@/lib/auth';
import { q, one } from '@/lib/db';
import { limiter } from '@/lib/securite';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const u = await utilisateurCourant();
  if (!u) return new Response(null, { status: 401 });
  let b: { lecon?: unknown; tranches?: unknown; duree?: unknown };
  try { b = JSON.parse((await req.text()).slice(0, 1000)); } catch { return new Response(null, { status: 400 }); }
  const lecon = typeof b.lecon === 'string' && UUID.test(b.lecon) ? b.lecon : null;
  const tranches = typeof b.tranches === 'string' && /^[01]{100}$/.test(b.tranches) ? b.tranches : null;
  const duree = typeof b.duree === 'number' && b.duree > 0 && b.duree < 86400 ? Math.round(b.duree) : null;
  if (!lecon || !tranches) return new Response(null, { status: 400 });
  if (!(await limiter(`vues:${u.id}`, 60, 60))) return new Response(null, { status: 429 });
  if (!(await one(`select 1 from lesson_views where user_id = $1 and lesson_id = $2`, [u.id, lecon]))) return new Response(null, { status: 404 });
  const avant = await one<{ tranches: string }>(`select tranches from video_vues where user_id = $1 and lesson_id = $2`, [u.id, lecon]);
  const fusion = avant ? [...tranches].map((c, i) => (c === '1' || avant.tranches[i] === '1' ? '1' : '0')).join('') : tranches;
  await q(`insert into video_vues (user_id, lesson_id, tranches, duree) values ($1, $2, $3, $4)
           on conflict (user_id, lesson_id) do update set tranches = excluded.tranches, duree = coalesce(excluded.duree, video_vues.duree), updated_at = now()`,
    [u.id, lecon, fusion, duree]);
  return new Response(null, { status: 204 });
}
