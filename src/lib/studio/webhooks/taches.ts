// Les tâches différées de ce module (src/lib/studio/taches.ts) : « webhooks.<nom> ».
import 'server-only';
import type { Gestionnaire } from '../taches';
import { livrer } from './webhooks';

export const taches: Record<string, Gestionnaire> = {
  async livrer(p) { if (typeof p.livraison === 'string' && /^[0-9a-f-]{36}$/i.test(p.livraison)) await livrer(p.livraison); },
};
