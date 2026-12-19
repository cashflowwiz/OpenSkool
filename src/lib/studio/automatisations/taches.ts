// Les tâches différées de ce module (src/lib/studio/taches.ts) : « automatisations.<nom> ».
import 'server-only';
import type { Gestionnaire } from '../taches';
import { avancer, reveiller } from './moteur';
import { estUuid } from './modele';

export const taches: Record<string, Gestionnaire> = {
  async avancer(p) { if (estUuid(p.run)) await avancer(p.run); },
  async reveiller(p) { if (estUuid(p.automation)) await reveiller(p.automation, estUuid(p.apres) ? p.apres : undefined); },
};
