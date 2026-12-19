// Les outils ouverts sur ce site : l'espace membre seul (cours et communauté), ou tout le studio avec lui (tunnels,
// offres, e-mails, SMS, automatisations, affiliés). Choisi à l'installation, changé dans les réglages. Le choix ne touche
// que les menus et les écrans de l'administration : rien n'est effacé, et ce qui est déjà en ligne continue.
import 'server-only';
import { cache } from 'react';
import { DEPART, type Outils } from './edition';
import { ecrireSection, lireSection } from './studio/reglages-studio';

export type { Outils };
export const estOutils = (v: unknown): v is Outils => v === 'communaute' || v === 'tout';

export const outils = cache(async (): Promise<Outils> => {
  const { ouverts } = await lireSection<{ ouverts: Outils }>('outils', { ouverts: DEPART });
  return estOutils(ouverts) ? ouverts : DEPART;
});
export const studioOuvert = async (): Promise<boolean> => (await outils()) === 'tout';
export const ecrireOutils = (ouverts: Outils): Promise<void> => ecrireSection('outils', { ouverts });

/** La première page de l'administration : le tableau de bord du studio, ou l'admin de l'espace membre quand il est seul. */
export const accueilAdmin = async (): Promise<'/studio' | '/admin'> => ((await studioOuvert()) ? '/studio' : '/admin');
