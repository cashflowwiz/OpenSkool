// Annuler et refaire, pour l'éditeur de page : une suite de pages, et l'endroit où l'on est. Des fonctions pures.
import type { Page } from './pages';

const PAS_MAX = 100;
/** Deux frappes dans le même champ à moins de ceci l'une de l'autre ne font qu'un pas. */
const REGROUPE_MS = 1200;

export interface Historique { avant: Page[]; page: Page; apres: Page[]; cle: string | null; a: number }

export const debuter = (page: Page): Historique => ({ avant: [], page, apres: [], cle: null, a: 0 });

export function poser(h: Historique, page: Page, cle: string | null = null, maintenant = Date.now()): Historique {
  if (page === h.page) return h;
  const meme = cle !== null && cle === h.cle && maintenant - h.a < REGROUPE_MS;
  return { avant: meme ? h.avant : [...h.avant, h.page].slice(-PAS_MAX), page, apres: [], cle, a: maintenant };
}
export function annuler(h: Historique): Historique {
  if (!h.avant.length) return h;
  return { avant: h.avant.slice(0, -1), page: h.avant[h.avant.length - 1], apres: [h.page, ...h.apres], cle: null, a: 0 };
}
export function refaire(h: Historique): Historique {
  if (!h.apres.length) return h;
  return { avant: [...h.avant, h.page], page: h.apres[0], apres: h.apres.slice(1), cle: null, a: 0 };
}
