// Fabrique des commandes normalisées (src/lib/paiements/commandes.ts), pour les essais et la base de démonstration.
import type { CommandeNormalisee, StatutAbonnement, Intervalle } from '../src/lib/paiements/commandes';

let n = 0;
export interface Options {
  email: string; prenom?: string; nom?: string; produit: string; mode?: 'one_off' | 'subscription';
  interval?: Intervalle; montant?: number; statut?: StatutAbonnement | null;
  debut: Date; paiements?: number; rembourse?: boolean; offert?: boolean; finPeriode?: Date;
}

export function commande(o: Options): CommandeNormalisee {
  n++;
  const mode = o.mode ?? 'subscription';
  const montant = o.montant ?? 49;
  const pas = o.interval === 'year' ? 365 : 30;
  const nbPaiements = o.offert ? 0 : o.paiements ?? 1;
  const payments = Array.from({ length: nbPaiements }, (_, i) => {
    const d = new Date(o.debut.getTime() + i * pas * 86400e3);
    const dernier = i === nbPaiements - 1;
    return {
      uuid: `pay_essai_${n}_${i}`, status: (o.rembourse && dernier ? 'refunded' : 'succeeded') as 'refunded' | 'succeeded', paid_at: d.toISOString(),
      amount_excl_tax: montant, amount_incl_tax: +(montant * 1.2).toFixed(2), currency: 'USD',
      refunded_amount_excl_tax: o.rembourse && dernier ? montant : null,
    };
  });
  const statut = mode === 'subscription' && !o.offert ? (o.statut ?? 'active') : null;
  const fulfillable = o.offert ? true : mode === 'subscription' ? statut === 'active' || statut === 'canceling' : !o.rembourse;
  const fin = o.finPeriode ?? new Date(o.debut.getTime() + nbPaiements * pas * 86400e3);
  return {
    uuid: `essai_${n}`,
    provider: 'essai',
    email: o.email, prenom: o.prenom ?? null, nom: o.nom ?? null,
    first_paid_at: o.offert ? null : o.debut.toISOString(),
    access_granted_at: o.offert ? o.debut.toISOString() : null,
    access_revoked_at: null,
    subscription_status: statut,
    current_period_ends_at: mode === 'subscription' && !o.offert ? fin.toISOString().slice(0, 10) : null,
    currency: 'USD', amount_excl_tax: o.offert ? 0 : montant, interval: mode === 'subscription' ? o.interval ?? 'month' : null,
    mode: o.offert ? 'one_off' : mode,
    items: [{ id: n * 10, product_uuid: o.produit, offer_uuid: 'offre_essai', title: 'Offre', is_fulfillable: fulfillable }],
    payments,
    created_at: o.debut.toISOString(),
    updated_at: new Date().toISOString(),
  };
}
