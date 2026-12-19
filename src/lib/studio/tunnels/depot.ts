// Où tombe un bloc qu'on glisse dans l'éditeur. Des calculs purs sur des rectangles déjà mesurés : la lecture de la page
// affichée et les événements du pointeur vivent dans components/studio/tunnels/glisser.ts.
import { peutDeposer, type Place, type Tenu } from './edition';
import type { Page } from './pages';

export interface Rect { gauche: number; droite: number; haut: number; bas: number }
export interface BlocMesure { id: string; haut: number; bas: number }
/** Une place telle qu'affichée. `bloc` : le rectangle de la section ou des colonnes qui la portent, null pour la page.
    `colonnes` : les rectangles de toutes les colonnes du même bloc, dans l'ordre. */
export interface PlaceMesuree { place: Place; rect: Rect; bloc: Rect | null; colonnes: Rect[]; blocs: BlocMesure[] }
/** `sensible` : où le pointeur vise cette place ; `rect` : où sa ligne se dessine. */
export interface Zone { place: Place; sensible: Rect; rect: Rect; blocs: BlocMesure[] }
export interface Cible { place: Place; index: number; y: number; gauche: number; largeur: number }

const PARTOUT: Rect = { gauche: -Infinity, droite: Infinity, haut: -Infinity, bas: Infinity };
const milieu = (a: number, b: number) => (a + b) / 2;

/** Le haut et le bas d'une section (ou de colonnes) restent à la place du dessus : c'est là qu'on se glisse entre deux blocs. */
export function zoneDe({ place, rect, bloc, colonnes, blocs }: PlaceMesuree): Zone {
  if (!bloc) return { place, sensible: PARTOUT, rect, blocs };
  const bord = Math.min(14, (bloc.bas - bloc.haut) / 4);
  const s: Rect = { ...bloc, haut: bloc.haut + bord, bas: bloc.bas - bord };
  const i = Number(place.split(':')[1] ?? -1), avant = colonnes[i - 1], apres = colonnes[i + 1];
  if (i >= 0 && colonnes.length > 1) {
    // Côte à côte, une colonne courte se vise sur toute la hauteur du bloc ; empilées (au téléphone), chacune a la sienne.
    if (colonnes[1].gauche >= colonnes[0].droite - 1) {
      if (avant) s.gauche = milieu(avant.droite, rect.gauche);
      if (apres) s.droite = milieu(rect.droite, apres.gauche);
    } else {
      if (avant) s.haut = milieu(avant.bas, rect.haut);
      if (apres) s.bas = milieu(rect.bas, apres.haut);
    }
  }
  return { place, sensible: s, rect, blocs };
}

/**
 * La place visée par le pointeur et la ligne à montrer ; null si rien ne bougerait. Les zones vont du dehors vers le
 * dedans : la plus profonde qui accepte ce bloc l'emporte, une place interdite laisse la main à celle qui l'entoure.
 */
export function viser(page: Page, tenu: Tenu, zones: Zone[], x: number, y: number): Cible | null {
  const z = zones.filter(({ sensible: s, place }) => x >= s.gauche && x <= s.droite && y >= s.haut && y <= s.bas && peutDeposer(page, tenu, place)).at(-1);
  if (!z) return null;
  const { blocs, rect } = z, n = blocs.length;
  const suivant = blocs.findIndex((b) => y < milieu(b.haut, b.bas)), index = suivant < 0 ? n : suivant;
  const ici = 'id' in tenu ? blocs.findIndex((b) => b.id === tenu.id) : -1;
  if (ici >= 0 && (index === ici || index === ici + 1)) return null;
  const ligne = !n ? rect.haut : index === 0 ? blocs[0].haut - 8 : index === n ? blocs[n - 1].bas + 8 : milieu(blocs[index - 1].bas, blocs[index].haut);
  return { place: z.place, index, y: Math.min(rect.bas - 2, Math.max(rect.haut + 2, ligne)), gauche: rect.gauche, largeur: rect.droite - rect.gauche };
}

const BORD = 64, VITESSE_MIN = 90, VITESSE_MAX = 1100;
/** La vitesse du défilement (px par seconde, négative vers le haut) quand le pointeur approche d'un bord, ou le passe. */
export function vitesseDefilement(y: number, haut: number, bas: number): number {
  const bord = Math.min(BORD, (bas - haut) / 4);
  if (bord <= 0) return 0;
  const force = (d: number) => VITESSE_MIN + (VITESSE_MAX - VITESSE_MIN) * Math.min(1, 1 - d / bord) ** 2;
  if (y < haut + bord) return -force(Math.max(0, y - haut));
  if (y > bas - bord) return force(Math.max(0, bas - y));
  return 0;
}
