// L'ordre des pages d'un tunnel, vu du visiteur. Les ventes l'appellent après un paiement ou une réponse à une offre.
import 'server-only';
import { q } from '../../db';
import { estUuid } from './pages';

export interface EtapeOrdonnee { id: string; kind: string; slug: string; published: boolean; settings: { yes_step?: string | null; no_step?: string | null } }

/**
 * L'étape qui suit `courantId` dans la liste ordonnée, ou null à la fin.
 * Le visiteur n'avance que vers l'avant : une étape choisie (yes_step, no_step) placée avant l'étape courante, ou elle
 * même, est ignorée. C'est ce qui rend toute boucle impossible, quel que soit l'ordre donné ensuite aux étapes.
 */
export function suivante<T extends EtapeOrdonnee>(etapes: T[], courantId: string, decision?: 'yes' | 'no'): T | null {
  const i = etapes.findIndex((e) => e.id === courantId);
  if (i < 0) return null;
  const courante = etapes[i];
  const choisie = decision === 'yes' ? courante.settings?.yes_step : decision === 'no' ? courante.settings?.no_step : null;
  if (choisie) {
    const j = etapes.findIndex((e) => e.id === choisie);
    // Une étape choisie mais dépubliée : on continue dans l'ordre à partir d'elle.
    if (j > i) return etapes.slice(j).find((e) => e.published) ?? null;
  }
  let j = i + 1;
  // Un « oui » à une offre saute la ou les offres de repli qui la suivent : elles s'adressent à ceux qui ont dit non.
  if (decision === 'yes') while (j < etapes.length && etapes[j].kind === 'downsell') j++;
  return etapes.slice(j).find((e) => e.published) ?? null;
}

/** Pour l'administrateur qui essaie un tunnel avant de le publier : une étape en attente se suit comme une autre. */
export const commePubliees = <T extends EtapeOrdonnee>(etapes: T[]): T[] => etapes.map((e) => ({ ...e, published: true }));

export const cheminEtape = (tunnel: string, etape: string): string => `/f/${tunnel}/${etape}`;

/**
 * Le chemin de l'étape qui suit (« /f/<tunnel>/<étape> »), ou null à la fin du tunnel.
 * - sans décision : après une inscription ou un paiement ;
 * - 'yes' ou 'no' : la réponse à une offre (upsell, downsell), qui suit settings.yes_step ou settings.no_step, à défaut
 *   l'ordre des étapes (un « oui » à un upsell saute le downsell qui le suit) ;
 * - `essai` : un administrateur parcourt un tunnel pas encore publié.
 */
export async function etapeSuivante(etapeId: string, decision?: 'yes' | 'no', essai = false): Promise<string | null> {
  if (!estUuid(etapeId)) return null;
  const etapes = await q<EtapeOrdonnee & { tunnel: string }>(
    `select s.id, s.kind, s.slug, s.published, s.settings, f.slug as tunnel
     from funnel_steps s join funnels f on f.id = s.funnel_id
     where f.archived_at is null and s.funnel_id = (select funnel_id from funnel_steps where id = $1)
     order by s.position, s.created_at, s.id`, [etapeId]);
  const e = suivante(essai ? commePubliees(etapes) : etapes, etapeId.toLowerCase(), decision);
  return e ? cheminEtape(e.tunnel, e.slug) : null;
}
