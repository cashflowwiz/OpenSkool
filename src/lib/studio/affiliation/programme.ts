// Le programme d'affiliation : ses règles (Affiliates › Program) et le calcul d'une commission.
import 'server-only';
import { lireSection, ecrireSection } from '../reglages-studio';

export interface Commission { type: 'percent' | 'fixed'; value: number; recurring: boolean }

export interface Programme {
  actif: boolean;
  /** La commission des offres qui n'en ont pas une à elles. Fixe : en unités de la devise de la vente. */
  commission: Commission;
  /** Durée du cookie posé par un lien d'affilié, en jours. Le dernier clic gagne. */
  jours_cookie: number;
  /** Une commission devient payable après ce délai, le temps des remboursements. */
  jours_attente: number;
  /** Les nouveaux affiliés attendent une validation. */
  validation: boolean;
  conditions: string;
}

export const PROGRAMME_DEFAUT: Programme = {
  actif: false, commission: { type: 'percent', value: 30, recurring: true }, jours_cookie: 60, jours_attente: 30, validation: true, conditions: '',
};

export const lireProgramme = () => lireSection<Programme>('affiliation', PROGRAMME_DEFAUT);
export const ecrireProgramme = (p: Programme) => ecrireSection('affiliation', p);

export function lireCommission(v: unknown): Commission | null {
  const c = v as Partial<Commission> | null;
  if (!c || (c.type !== 'percent' && c.type !== 'fixed') || typeof c.value !== 'number' || !(c.value >= 0)) return null;
  return { type: c.type, value: c.type === 'percent' ? Math.min(c.value, 100) : c.value, recurring: Boolean(c.recurring) };
}

// La commission d'un débit, en centimes : ligne par ligne, selon la règle de l'offre ou celle du programme. Jamais plus
// que ce qui a été encaissé. Un renouvellement ne compte que si la règle est récurrente ; un paiement en plusieurs fois
// compte à chaque échéance pour un pourcentage, une seule fois pour un montant fixe.
export function calculerCommission(
  lignes: { amount_cents: number; regle: Commission | null }[], defaut: Commission, kind: 'initial' | 'upsell' | 'renewal' | 'installment',
): number {
  let total = 0;
  for (const l of lignes) {
    if (l.amount_cents <= 0) continue;
    const r = l.regle ?? defaut;
    if (kind === 'renewal' && !r.recurring) continue;
    if (kind === 'installment' && r.type === 'fixed') continue;
    total += Math.min(l.amount_cents, r.type === 'percent' ? Math.round((l.amount_cents * r.value) / 100) : Math.round(r.value * 100));
  }
  return total;
}

// « 30% of every payment », « 20 on the first payment » : la règle en clair.
export function direCommission(c: Commission): string {
  const quoi = c.recurring ? 'every payment' : 'the first payment';
  return c.type === 'percent' ? `${c.value}% of ${quoi}` : `${c.value} on ${quoi}`;
}
