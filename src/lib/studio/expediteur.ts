// L'expéditeur des e-mails du studio et le pied légal (adresse postale), réglés dans Studio › Settings › Sender.
import 'server-only';
import { lireSection, ecrireSection } from './reglages-studio';

export interface Expediteur {
  /** Le nom affiché dans la boîte de réception. */
  nom: string;
  /** L'adresse d'envoi (sur un domaine vérifié chez le service d'envoi). Vide : MAIL_FROM. */
  email: string;
  /** Les réponses arrivent ici. Vide : l'adresse d'envoi. */
  repondre_a: string;
  /** L'adresse postale, obligatoire au pied des e-mails de marketing. */
  adresse_postale: string;
}

const DEFAUTS: Expediteur = { nom: '', email: '', repondre_a: '', adresse_postale: '' };

export const lireExpediteur = () => lireSection<Expediteur>('expediteur', DEFAUTS);
export const ecrireExpediteur = (e: Expediteur) => ecrireSection('expediteur', e);
