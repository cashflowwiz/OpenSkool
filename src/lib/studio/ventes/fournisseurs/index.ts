// Le fournisseur qui encaisse les ventes du studio, et s'il peut servir le visiteur présent.
import 'server-only';
import { cleStripe, cleWhop, essaiPermis, lireReglagesVentes } from '../reglages';
import { essai } from './essai';
import { stripe } from './stripe';
import type { FournisseurVentes, IdFournisseur } from './types';
import { whop } from './whop';

export const fournisseurVentes = (id: string): FournisseurVentes => {
  if (id === 'stripe') return stripe;
  if (id === 'whop') return whop;
  if (id === 'test') return essai;
  throw new Error(`Unknown payment provider: ${id}`);
};

/** Le fournisseur choisi dans les réglages. `test` : aucune vente réelle ; `ouvert` : ce visiteur peut commander. */
export async function fournisseurActif(): Promise<{ id: IdFournisseur; test: boolean; ouvert: boolean }> {
  const { fournisseur } = await lireReglagesVentes();
  if (fournisseur === 'test') return { id: 'test', test: true, ouvert: await essaiPermis() };
  const mode = await (fournisseur === 'whop' ? cleWhop() : cleStripe());
  if (!mode) return { id: fournisseur, test: false, ouvert: false };
  return { id: fournisseur, test: mode === 'test', ouvert: mode === 'live' || (await essaiPermis()) };
}
