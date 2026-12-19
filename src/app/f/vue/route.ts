// L'affichage d'une étape, signalé par la page elle-même (components/studio/tunnels/Vue.tsx). Pose l'identifiant du
// visiteur et sa provenance, et compte une vue : jamais celles d'un administrateur, ni celles des robots.
import { utilisateurCourant } from '@/lib/auth';
import { q, one } from '@/lib/db';
import { ipDe, limiter } from '@/lib/securite';
import { emettre } from '@/lib/studio/evenements';
import { estUuid } from '@/lib/studio/tunnels/pages';
import { assurerVisiteur, contactCourant, estRobot, lireProvenance, noterProvenance } from '@/lib/studio/tunnels/visiteur';

const rien = (status = 204) => new Response(null, { status });

export async function POST(req: Request) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return rien(403);
  let b: { etape?: unknown; adresse?: unknown; referent?: unknown };
  try { b = JSON.parse((await req.text()).slice(0, 4000)); } catch { return rien(400); }
  if (!b || !estUuid(b.etape)) return rien(400);
  if (estRobot(req.headers.get('user-agent'))) return rien();
  if (!(await limiter(`tunnel-vue:${ipDe(req.headers)}`, 120, 60))) return rien(429);
  const u = await utilisateurCourant();
  if (u?.vraiAdmin) return rien();
  const e = await one<{ id: string; funnel_id: string }>(
    `select s.id, s.funnel_id from funnel_steps s join funnels f on f.id = s.funnel_id where s.id = $1 and s.published and f.archived_at is null`, [b.etape]);
  if (!e) return rien(404);
  await noterProvenance(lireProvenance(typeof b.adresse === 'string' ? b.adresse : '', typeof b.referent === 'string' ? b.referent : '', req.headers.get('host') ?? ''));
  const visiteur = await assurerVisiteur();
  const contact = await contactCourant();
  // Pour un contact reconnu, une visite s'inscrit à son journal ; une page rechargée dans la demi-heure n'en fait pas une autre.
  const recente = contact ? await one(`select 1 from page_views where step_id = $1 and contact_id = $2 and at > now() - interval '30 minutes' limit 1`, [e.id, contact.id]) : null;
  await q(`insert into page_views (step_id, visitor, contact_id) values ($1, $2, $3)`, [e.id, visiteur, contact?.id ?? null]);
  if (contact && !recente) await emettre(contact.id, 'page.visited', { funnel_id: e.funnel_id, step_id: e.id });
  return rien();
}
