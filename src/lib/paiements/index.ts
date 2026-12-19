// La liste des moyens de paiement branchés. Chaque fournisseur reçoit ses événements à /api/paiements/<id>,
// les vérifie, relit l'état chez lui si besoin, le traduit en CommandeNormalisee (./commandes.ts) et l'applique.
//
// Brancher un autre moyen de paiement (Paddle, Lemon Squeezy, PayPal…) :
//   1. écrire src/lib/paiements/<id>.ts avec une fonction recevoir(req) qui vérifie la signature et appelle
//      appliquerCommande() puis accueillir() — whop.ts et stripe.ts servent de modèles ;
//   2. ajouter ses réglages secrets à NomReglage (src/lib/reglages.ts) ;
//   3. l'ajouter à FOURNISSEURS ci-dessous : l'onglet Paiements de l'admin et l'installation l'affichent seuls.
import 'server-only';
import { siteUrl } from '../config';
import type { NomReglage } from '../reglages';
import { recevoirWhop, EVENEMENTS_WHOP, EVENEMENTS_WHOP_VENTES } from './whop';
import { recevoirStripe, EVENEMENTS_STRIPE, EVENEMENTS_VENTES, compteDeLaCle } from './stripe';
import { PERMISSIONS_WHOP, verifierCleWhop } from '../studio/ventes/fournisseurs/whop-api';

export interface ChampReglage {
  nom: NomReglage;
  label: string;
  motif: RegExp;
  exemple: string;
  /** Vérifie la valeur chez le fournisseur avant de la garder : un message d'erreur, ou null si elle est bonne. */
  verifier?: (valeur: string) => Promise<string | null>;
  /** Ne sert qu'aux tunnels du studio : l'espace membre s'en passe. */
  ventes?: boolean;
}

export interface Fournisseur {
  id: 'whop' | 'stripe';
  nom: string;
  /** Où, chez le fournisseur, se règle l'adresse des événements. */
  ou: string;
  evenements: string[];
  /** Ceux que seules les ventes du studio traitent. */
  evenementsVentes: string[];
  /** Ce que sa clé d'API doit pouvoir faire, pour ces ventes. */
  permissions?: string[];
  /** Ce que l'identifiant d'une formation ressemble chez lui (fiche de la formation). */
  refs: string;
  lienAchat: string;
  reglages: ChampReglage[];
  recevoir: (req: Request) => Promise<{ statut: number; corps: Record<string, unknown> }>;
}

export const FOURNISSEURS: Fournisseur[] = [
  {
    id: 'stripe', nom: 'Stripe', ou: 'Stripe: Developers, Webhooks, Add destination', evenements: EVENEMENTS_STRIPE, evenementsVentes: EVENEMENTS_VENTES,
    refs: 'prod_… (product) or price_… (price)', lienAchat: 'https://buy.stripe.com/…',
    reglages: [
      { nom: 'STRIPE_SECRET_KEY', label: 'API key (restricted, preferably)', motif: /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,250}$/, exemple: 'rk_live_…',
        verifier: async (v) => ((await compteDeLaCle(v)) ? null : 'Stripe rejected this key.') },
      { nom: 'STRIPE_WEBHOOK_SECRET', label: 'Webhook signing secret', motif: /^whsec_[A-Za-z0-9]{10,250}$/, exemple: 'whsec_…' },
    ],
    recevoir: recevoirStripe,
  },
  {
    id: 'whop', nom: 'Whop', ou: 'Whop: Developer, Webhooks', evenements: EVENEMENTS_WHOP, evenementsVentes: EVENEMENTS_WHOP_VENTES, permissions: PERMISSIONS_WHOP,
    refs: 'prod_… (product) or plan_… (price)', lienAchat: 'https://whop.com/checkout/plan_…',
    reglages: [
      { nom: 'WHOP_API_KEY', label: 'API key, to take payments in your funnels', motif: /^[A-Za-z0-9_-]{20,300}$/, exemple: 'apik_…', verifier: verifierCleWhop, ventes: true },
      { nom: 'WHOP_WEBHOOK_SECRET', label: 'Webhook secret', motif: /^(ws_|whsec_)[\x21-\x7e]{10,300}$/, exemple: 'ws_…' },
    ],
    recevoir: recevoirWhop,
  },
];

export function fournisseur(id: string): Fournisseur | null {
  return FOURNISSEURS.find((f) => f.id === id) ?? null;
}

export function adresseWebhook(id: Fournisseur['id']): string {
  return `${siteUrl()}/api/paiements/${id}`;
}
