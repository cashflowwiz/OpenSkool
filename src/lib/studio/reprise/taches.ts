// La tâche de la reprise : un tour de quelques secondes, qui planifie le suivant.
import 'server-only';
import type { Gestionnaire } from '../taches';
import { avancer } from './moteur';

export const taches: Record<string, Gestionnaire> = {
  avancer: async (p) => { if (typeof p.id === 'string') await avancer(p.id); },
};
