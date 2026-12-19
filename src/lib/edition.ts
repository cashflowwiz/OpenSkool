// OpenFunnel et OpenSkool sont le même logiciel : seul ce fichier change d'un dépôt à l'autre. Il dit ce qu'un site
// neuf ouvre : tout (OpenFunnel), ou l'espace membre seul (OpenSkool). Chaque site change ce choix dans ses réglages.
export type Outils = 'communaute' | 'tout';
export const DEPART: Outils = 'communaute';
