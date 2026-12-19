// Les états d'une commande et d'un abonnement, en clair : partagés par la liste et la fiche.
import { dateCourte } from '@/lib/format';

export const ETAT_VENTE: Record<string, [string, string]> = { paid: ['Paid', 'vert'], partially_refunded: ['Partly refunded', 'orange'], refunded: ['Refunded', 'rouge'] };

// La prochaine date qui compte pour cet abonnement.
export function suiteAbo(a: { status: string; current_period_end: string | null; next_retry_at: string | null; cancel_at: string | null; canceled_at: string | null; installments_total: number | null; installments_paid: number }): string {
  const fois = a.installments_total ? `${a.installments_paid} of ${a.installments_total} paid` : '';
  const quand = a.status === 'past_due' ? (a.next_retry_at ? `next try ${dateCourte(a.next_retry_at)}` : 'waiting for a new card') : a.status === 'canceling' ? `ends ${dateCourte(a.cancel_at ?? a.current_period_end)}`
    : a.status === 'canceled' ? `ended ${dateCourte(a.canceled_at)}` : a.status === 'completed' ? '' : `next payment ${dateCourte(a.current_period_end)}`;
  return [fois, quand].filter(Boolean).join(' · ');
}
