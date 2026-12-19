// Les tâches différées de ce module (src/lib/studio/taches.ts) : « sms.<nom> ».
import 'server-only';
import type { Gestionnaire } from '../taches';
import { envoyerEnAttente } from './envoi';

export const taches: Record<string, Gestionnaire> = {
  envoyer: (p) => envoyerEnAttente(String(p.id)),
};
