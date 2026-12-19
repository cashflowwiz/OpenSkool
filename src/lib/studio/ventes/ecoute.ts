// Ce que ce module fait de chaque événement du journal (src/lib/studio/ecouteurs.ts) : rien. Les ventes réagissent à
// leurs paiements, pas au journal.
import 'server-only';
import type { Evenement } from '../evenements';

export async function ecouter(_e: Evenement): Promise<void> {}
