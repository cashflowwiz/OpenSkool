// Ce que les webhooks sortants font de chaque événement du journal (src/lib/studio/ecouteurs.ts).
import 'server-only';
import type { Evenement } from '../evenements';
import { diffuser } from './webhooks';

export async function ecouter(e: Evenement): Promise<void> {
  await diffuser(e);
}
