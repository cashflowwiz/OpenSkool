// Où va l'acheteur après un paiement ou une réponse à une offre : l'étape suivante du tunnel, ou la page de
// remerciement. Quand il n'y a plus d'offre à voir, le parcours est fini et le reçu part.
import 'server-only';
import { one } from '../../db';
import { etapeSuivante } from '../tunnels/parcours';
import { terminerParcours } from './recu';

export const MERCI = '/paiement/merci';

export async function allerApres(saleId: string, etapeId: string | null, decision?: 'yes' | 'no'): Promise<string> {
  const chemin = etapeId ? await etapeSuivante(etapeId, decision) : null;
  const [, , tunnel, slug] = chemin?.split('/') ?? [];
  const e = slug ? await one<{ kind: string }>(`select s.kind from funnel_steps s join funnels f on f.id = s.funnel_id where f.slug = $1 and s.slug = $2`, [tunnel, slug]) : null;
  if (e?.kind !== 'upsell' && e?.kind !== 'downsell') await terminerParcours(saleId);
  return chemin ?? MERCI;
}
