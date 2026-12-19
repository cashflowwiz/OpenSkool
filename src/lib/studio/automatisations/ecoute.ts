// Ce que les automatisations font de chaque événement du journal (src/lib/studio/ecouteurs.ts) : d'abord les contacts déjà
// dedans (un objectif atteint, une attente finie), puis ceux que l'événement fait entrer.
import 'server-only';
import type { Evenement } from '../evenements';
import { estDeclencheur } from './modele';
import { declencher, noterEvenement } from './moteur';

export async function ecouter(e: Evenement): Promise<void> {
  if (!e.contact_id || !estDeclencheur(e.type)) return;
  await noterEvenement(e);
  await declencher(e);
}
