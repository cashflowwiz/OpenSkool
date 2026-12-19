// Les réglages des ventes (Studio › Sales › Payments) : qui encaisse, la devise des nouveaux prix, et combien de temps
// un acheteur peut accepter une offre en un clic.
import 'server-only';
import { lireSection, ecrireSection } from '../reglages-studio';
import { deviseParDefaut, siteDemo } from '../../config';
import { lireReglage } from '../../reglages';
import type { IdFournisseur } from './fournisseurs/types';
import { compteWhop, type ModeWhop } from './fournisseurs/whop-api';

export interface ReglagesVentes {
  fournisseur: IdFournisseur;
  devise: string;
  un_clic_minutes: number;
}

export const UN_CLIC: [number, string][] = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [180, '3 hours'], [1440, '24 hours']];

// Les devises à deux décimales : tous les montants du studio sont en centièmes.
export const DEVISES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'RON', 'BRL', 'MXN', 'INR', 'SGD', 'HKD', 'ZAR', 'AED', 'MAD', 'ILS', 'TRY', 'THB', 'MYR', 'PHP'];

export async function lireReglagesVentes(): Promise<ReglagesVentes> {
  const devise = deviseParDefaut();
  return lireSection<ReglagesVentes>('ventes', { fournisseur: 'test', devise: DEVISES.includes(devise) ? devise : 'USD', un_clic_minutes: 60 });
}
export const ecrireReglagesVentes = (r: ReglagesVentes) => ecrireSection('ventes', r);

// Lu à chaque appel (et non figé au chargement) pour que les essais puissent jouer la production. Un site de
// démonstration garde les règles du développement : les commandes d'essai y sont ouvertes à tous et y comptent.
export const enProduction = (): boolean => process.env.NODE_ENV === 'production' && !siteDemo();

// Les ventes d'essai ne comptent que pendant le développement : un morceau de condition SQL sur l'alias de sales.
export const ventesComptees = (s = 's'): string => (enProduction() ? `not ${s}.test` : 'true');

// Une clé de test chez Stripe accepte la carte 4242 de n'importe qui : c'est un mode d'essai, avec les mêmes règles.
export async function cleStripe(): Promise<'live' | 'test' | null> {
  const c = await lireReglage('STRIPE_SECRET_KEY').catch(() => null);
  if (!c) return null;
  return /^(sk|rk)_live_/.test(c) ? 'live' : 'test';
}

// Le bac à sable de Whop suit les mêmes règles. Une clé que Whop ne connaît plus ne vend rien.
export async function cleWhop(): Promise<ModeWhop | null> {
  try { return (await compteWhop())?.mode ?? null; } catch (e) { console.error('[ventes whop]', (e as Error).message); return null; }
}

// L'essai ne doit jamais ouvrir un accès gratuit à un inconnu : hors développement, seul un administrateur connecté
// peut passer une commande d'essai.
export async function essaiPermis(): Promise<boolean> {
  if (!enProduction()) return true;
  try {
    const { utilisateurCourant } = await import('../../auth');
    return Boolean((await utilisateurCourant())?.vraiAdmin);
  } catch (e) {
    // Hors d'une requête (tâche, script), personne n'est connecté. Dans le doute, c'est non.
    if (!/outside a request scope/.test((e as Error).message)) console.error('[ventes]', (e as Error).message);
    return false;
  }
}
