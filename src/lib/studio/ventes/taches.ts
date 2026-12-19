// Les tâches différées de ce module (src/lib/studio/taches.ts) : « ventes.<nom> ». Toutes se rejouent sans dégât :
// chacune relit l'état en base (ou chez le prestataire) avant d'agir.
import 'server-only';
import type { Gestionnaire } from '../taches';
import { renouveler, synchroniserAbonnement } from './abonnements';
import { verifierCaisse } from './caisse';
import { livrerVente } from './confirmation';
import { estUuid } from './lecture';
import { verifierLigne } from './offre';
import { envoyerRecu } from './recu';
import { executerRemboursement } from './remboursements';

const id = (v: unknown): string => {
  if (!estUuid(v)) throw Object.assign(new Error('bad payload'), { definitif: true });
  return v;
};

export const taches: Record<string, Gestionnaire> = {
  /** Les accès, événements et abonnements d'une vente payée, si le serveur s'est arrêté avant la fin. */
  livrer: (p) => livrerVente(id(p.sale_id)),
  /** Le reçu, à la fin du parcours ou 15 minutes après le dernier achat. */
  recu: (p) => envoyerRecu(id(p.sale_id)),
  /** La fin d'une réservation : applique un paiement que personne n'a ramené, ou rend la place. */
  verifier_caisse: (p) => verifierCaisse(id(p.checkout_id), Number(p.tentative)),
  verifier_ligne: (p) => verifierLigne(id(p.item_id), Number(p.tentative)),
  /** L'échéance d'un abonnement tenu par le studio. */
  renouveler: async (p) => { await renouveler(id(p.subscription_id)); },
  /** Relit un abonnement chez Stripe, au cas où un webhook se serait perdu. */
  verifier_abonnement: (p) => synchroniserAbonnement(id(p.subscription_id)),
  reprendre_remboursement: (p) => executerRemboursement(id(p.refund_id)),
};
