// Ce qu'il faut pour afficher une étape publique : l'étape demandée, la suite du tunnel, le visiteur reconnu, les prix
// et les champs dont ses blocs ont besoin.
import 'server-only';
import { cache } from 'react';
import { q, one } from '../../db';
import { champsPersonnalises } from '../contacts-outils/champs';
import { pagePourRendu, tousLesBlocs, type Page } from './pages';
import { cheminEtape, commePubliees, suivante } from './parcours';
import { prixParId, type Etape, type Tunnel } from './etapes';
import { contactCourant, delaiPasse, premierPassage, variablesDe, visiteurCourant } from './visiteur';

export interface EtapePublique { tunnel: Tunnel; etapes: Etape[]; etape: Etape; page: Page }

/** L'étape à une adresse (sans `etape` : la première publiée). Un tunnel archivé n'a plus de page. */
export const etapePublique = cache(async (slugTunnel: string, slugEtape: string | null): Promise<EtapePublique | null> => {
  if (!/^[a-z0-9-]{1,60}$/.test(slugTunnel) || (slugEtape !== null && !/^[a-z0-9-]{1,60}$/.test(slugEtape))) return null;
  const tunnel = await one<Tunnel>(`select id, name, slug, goal, settings, archived_at, created_at from funnels where slug = $1 and archived_at is null`, [slugTunnel]);
  if (!tunnel) return null;
  const etapes = await q<Etape>(`select id, funnel_id, kind, name, slug, position, settings, published, updated_at, draft_at from funnel_steps where funnel_id = $1 order by position, created_at, id`, [tunnel.id]);
  const etape = slugEtape === null ? etapes.find((e) => e.published) : etapes.find((e) => e.slug === slugEtape);
  if (!etape) return null;
  const r = await one<{ page: unknown }>(`select page from funnel_steps where id = $1`, [etape.id]);
  return { tunnel, etapes, etape, page: pagePourRendu(r?.page) };
});

const JOUR_MS = 86400e3;

/** Le contexte du rendu, et l'adresse où mener le visiteur si son délai est passé. */
export async function contextePublic({ tunnel, etapes: toutes, etape, page }: EtapePublique) {
  // Seul un administrateur ouvre une étape pas encore publiée (PagePublique) : il parcourt le tunnel comme s'il l'était.
  const etapes = etape.published ? toutes : commePubliees(toutes);
  const blocs = [...tousLesBlocs(page.blocks)];
  const delai = tunnel.settings?.deadline ?? null;
  const [visiteur, contact] = await Promise.all([visiteurCourant(), contactCourant()]);
  const date = delai || blocs.some((b) => b.type === 'countdown' && b.mode !== 'fixed') ? await premierPassage(tunnel.id, visiteur, contact?.id ?? null) : null;
  const maintenant = Date.now();
  const debut = date?.getTime() ?? maintenant;
  const cible = delaiPasse(etape, delai, date, maintenant) ? toutes.find((e) => e.id === delai!.redirect_step && e.published) : null;
  const [champs, prix] = await Promise.all([
    blocs.some((b) => b.type === 'optin' && b.fields.some((f) => f.name.startsWith('custom:'))) ? champsPersonnalises() : [],
    prixParId(blocs.flatMap((b) => (b.type === 'pricing' ? b.plans.map((p) => p.price_id) : []))),
  ]);
  const suite = suivante(etapes, etape.id);
  return {
    rediriger: cible ? cheminEtape(tunnel.slug, cible.slug) : null,
    contexte: {
      etapeId: etape.id, apercu: false, suivante: suite ? cheminEtape(tunnel.slug, suite.slug) : null,
      etapes: Object.fromEntries(etapes.filter((e) => e.published).map((e) => [e.id, cheminEtape(tunnel.slug, e.slug)])),
      variables: variablesDe(contact), champs, prix, maintenant, debut, echeance: delai ? debut + delai.days * JOUR_MS : null,
    },
  };
}

/** Les étapes que leur auteur laisse aux moteurs de recherche (robots.txt et plan du site). */
export async function pagesIndexables(): Promise<{ chemin: string; maj: Date }[]> {
  const rows = await q<{ tunnel: string; slug: string; updated_at: string }>(
    `select f.slug as tunnel, s.slug, s.updated_at from funnel_steps s join funnels f on f.id = s.funnel_id
     where f.archived_at is null and s.published and s.settings->>'indexable' = 'true' order by f.created_at, s.position limit 5000`);
  return rows.map((r) => ({ chemin: cheminEtape(r.tunnel, r.slug), maj: new Date(r.updated_at) }));
}
