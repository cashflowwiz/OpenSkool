// Les tâches différées de ce module (src/lib/studio/taches.ts) : « affiliation.<nom> ».
import 'server-only';
import type { Gestionnaire } from '../taches';

export const taches: Record<string, Gestionnaire> = {};
