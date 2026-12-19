// Ce que l'affiliation fait des événements : un débit encaissé donne une commission, un remboursement la réduit.
import 'server-only';
import type { Evenement } from '../evenements';
import { ajusterCommission, creerCommission } from './commissions';

export async function ecouter(e: Evenement): Promise<void> {
  const charge = typeof e.data.charge_id === 'string' ? e.data.charge_id : null;
  if (!charge) return;
  if (e.type === 'charge.succeeded') await creerCommission(charge);
  if (e.type === 'charge.refunded') await ajusterCommission(charge);
}
