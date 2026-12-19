// Ce qu'un moyen d'encaisser doit savoir faire pour les bons de commande et les offres en un clic. Les modules de vente
// ne connaissent que cette interface ; ./essai.ts simule les cartes, ./stripe.ts passe par Stripe, ./whop.ts par Whop.
//
// La règle commune : chaque demande porte un identifiant stable (passage ou ligne) et un numéro d'essai. Rejouer la
// même demande rend le même résultat, sans débiter deux fois.

export type CarteEssai = 'ok' | 'refus' | 'renouvellement';
export const estCarteEssai = (v: unknown): v is CarteEssai => v === 'ok' || v === 'refus' || v === 'renouvellement';

export interface LigneAPayer { titre: string; montant_cents: number }

export interface DemandePaiement {
  venteId: string;
  caisseId: string;
  tentative: number;
  email: string;
  devise: string;
  total_cents: number;
  lignes: LigneAPayer[];
  /** La carte doit resservir : offres en un clic, abonnements. */
  garderCarte: boolean;
  /** Ce qui suit le paiement (renouvellements), montré aussi sur la page du prestataire. */
  mention: string;
  /** La page de paiement ferme avant la fin de la réservation. */
  expire: Date;
  /** Où revenir sans payer. */
  retour: string;
  carteEssai?: CarteEssai;
}

export type ResultatPaiement =
  | { etat: 'paye'; reference: string | null; client: string | null; moyen: string | null }
  | { etat: 'rediriger'; url: string; session: string }
  | { etat: 'refuse'; message: string };

export interface DemandeDebit {
  venteId: string;
  ligneId: string;
  tentative: number;
  titre: string;
  devise: string;
  montant_cents: number;
  client: string | null;
  moyen: string | null;
  email: string;
  retour: string;
  expire: Date;
  mention: string;
}

export type ResultatDebit =
  | { etat: 'paye'; reference: string }
  | { etat: 'refuse'; message: string }
  /** La banque veut voir le client (authentification), ou aucune carte n'est enregistrée : il faut une page de paiement.
      `reference` : le débit commencé, que le client peut encore confirmer sur cette page. */
  | { etat: 'carte'; reference?: string };

/** L'état d'une page de paiement, relu chez le prestataire : jamais celui que raconte l'adresse de retour. */
export interface SessionLue {
  etat: 'ouverte' | 'expiree' | 'payee' | 'enregistree' | 'en_cours';
  montant_cents: number;
  devise: string | null;
  reference: string | null;
  client: string | null;
  moyen: string | null;
}
export interface Pages {
  lire(session: string): Promise<SessionLue>;
  /** Ferme une page encore ouverte. Faux si elle ne l'était plus (payée entre-temps, par exemple). */
  fermer(session: string): Promise<boolean>;
}

/** L'échéance d'un abonnement que le studio tient lui-même. */
export interface DemandePrelevement {
  abonnementId: string;
  venteId: string;
  titre: string;
  devise: string;
  montant_cents: number;
  /** La fin de la période à payer, et le numéro de ce débit dans la vie de l'abonnement. */
  echeance: Date;
  numero: number;
  /** Le client est là (il vient de cliquer) et peut répondre à sa banque. */
  present: boolean;
  /** L'abonnement a été arrêté entre-temps : retrouver le débit déjà parti, sans en lancer un autre. */
  relire: boolean;
  client: string | null;
  moyen: string | null;
  /** La même demande est déjà partie à ce moment-là, sans réponse connue : la retrouver avant de la refaire. */
  partie: Date | null;
}
export type ResultatPrelevement =
  | { etat: 'paye'; reference: string | null }
  | { etat: 'refuse'; message: string }
  /** La banque demande au client de confirmer : sur cette page. */
  | { etat: 'confirmer'; url: string }
  | { etat: 'en_cours' };

export interface RemboursementLu { reference: string; montant_cents: number; /** Le remboursement du studio qui l'a demandé. */ notre: string | null }
export interface LitigeLu { debit: string | null; etat: 'question' | 'open' | 'won' | 'lost'; reference: string; montant_cents: number }

export interface AbonnementAOuvrir {
  id: string;
  offerId: string | null;
  titre: string;
  client: string | null;
  devise: string;
  amount_cents: number;
  next_discount_cents: number;
  interval: string;
  interval_count: number;
  /** Le prochain paiement ; pour un essai, sa fin. */
  premier: Date;
  essai: boolean;
  paiementsRestants: number | null;
}

export type IdFournisseur = 'test' | 'stripe' | 'whop';
export const NOMS: Record<IdFournisseur, string> = { test: 'The test card', stripe: 'Stripe', whop: 'Whop' };

export interface FournisseurVentes {
  id: IdFournisseur;
  payer(d: DemandePaiement): Promise<ResultatPaiement>;
  debiter(d: DemandeDebit): Promise<ResultatDebit>;
  /** La page où le client confirme un achat en un clic que sa banque a refusé de passer sans lui. */
  pageDeSecours(d: DemandeDebit, commence?: string): Promise<{ url: string; session: string }>;
  /** Les pages de paiement du prestataire ; absent quand il n'en a pas (cartes d'essai). */
  pages?: Pages;
  /** Le débit réussi d'une offre en un clic, retrouvé quand sa réponse s'est perdue. */
  debitDeLaLigne?(client: string, ligneId: string): Promise<{ reference: string; montant_cents: number } | null>;
  rembourser(d: { reference: string; montant_cents: number; remboursementId: string }): Promise<{ reference: string }>;
  /** Rend l'identifiant de l'abonnement chez le prestataire, ou null quand le studio le renouvelle lui-même. */
  ouvrirAbonnement(a: AbonnementAOuvrir): Promise<string | null>;
  resilier(reference: string, quand: 'periode' | 'maintenant'): Promise<void>;
  /** Débite l'échéance d'un abonnement tenu par le studio ; absent quand le prestataire renouvelle lui-même. */
  prelever?(d: DemandePrelevement): Promise<ResultatPrelevement>;
  /** La page où le client change de carte, ou null quand le studio montre la sienne. */
  pageCarte(d: { client: string | null; abonnementId: string; venteId: string; titre: string; devise: string; retour: string }): Promise<string | null>;
  /** Les remboursements d'un débit, y compris ceux faits hors du studio. */
  remboursements?(debit: string): Promise<RemboursementLu[]>;
  litige?(id: string): Promise<LitigeLu>;
}

/** Une erreur à montrer telle quelle à l'acheteur ou à l'administrateur. */
export class ErreurVente extends Error {
  constructor(message: string, public champ?: string) { super(message); }
}
