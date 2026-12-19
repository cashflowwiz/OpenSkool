// Le mode d'essai : des cartes simulées, pour essayer tout le parcours sans argent réel. Le numéro tapé ne quitte pas
// le navigateur : seul le scénario choisi (acceptée, refusée, refusée au renouvellement) arrive ici, et rien d'une
// carte n'est enregistré. Hors développement, seul un administrateur connecté peut s'en servir (essaiPermis).
import 'server-only';
import { essaiPermis } from '../reglages';
import { ErreurVente, type FournisseurVentes } from './types';

export const REFUS = 'Your card was declined. Try another card, or contact your bank.';
export const FERME = 'This page isn’t taking orders yet.';

// Le moyen de paiement gardé : « essai:ok » ou « essai:renouvellement » (accepté aujourd'hui, refusé plus tard).
export const renouvellementRefuse = (moyen: string | null): boolean => moyen === 'essai:renouvellement';

async function verifier(): Promise<void> {
  if (!(await essaiPermis())) throw new ErreurVente(FERME);
}

export const essai: FournisseurVentes = {
  id: 'test',
  async payer(d) {
    await verifier();
    if (!d.carteEssai) throw new ErreurVente('Enter a test card number.', 'carte');
    if (d.carteEssai === 'refus') return { etat: 'refuse', message: REFUS };
    return { etat: 'paye', reference: d.total_cents > 0 ? `essai_${d.caisseId}_${d.tentative}` : null, client: null, moyen: `essai:${d.carteEssai}` };
  },
  async debiter(d) {
    await verifier();
    if (!d.moyen) return { etat: 'carte' };
    return { etat: 'paye', reference: `essai_${d.ligneId}_${d.tentative}` };
  },
  async pageDeSecours(d) {
    await verifier();
    return { url: `/paiement/carte?ligne=${d.ligneId}`, session: `essai_page_${d.ligneId}_${d.tentative}` };
  },
  async rembourser(d) { return { reference: `essai_r_${d.remboursementId}` }; },
  async ouvrirAbonnement() { return null; },
  async resilier() { /* le studio tient seul ces abonnements */ },
  async pageCarte() { return null; },
};
