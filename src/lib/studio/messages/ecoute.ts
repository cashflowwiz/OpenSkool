// Ce que ce module fait de chaque événement du journal (src/lib/studio/ecouteurs.ts). Les SMS passent aussi par ici.
import 'server-only';
import type { Evenement } from '../evenements';
import { apresConfirmation, demanderConfirmation } from './confirmation';
import { arreterALAchat, reprendreApresConfirmation, sortirDeToutes } from './sequences';

export async function ecouter(e: Evenement): Promise<void> {
  if (!e.contact_id) return;
  switch (e.type) {
    case 'form.submitted':
      if (e.data.double_optin === true) await demanderConfirmation(e.contact_id, e.id, e.data.sequence);
      return;
    case 'email.confirmed':
      await reprendreApresConfirmation(e.contact_id);
      return apresConfirmation(e.contact_id, e.id);
    case 'email.unsubscribed':
    case 'email.bounced':
      return sortirDeToutes(e.contact_id);
    case 'offer.purchased':
      return arreterALAchat(e.contact_id, e.data.offer_id);
  }
}
