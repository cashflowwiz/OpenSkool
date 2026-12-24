// Les gestes de l'éditeur sur une page : ajouter, modifier, déplacer, dupliquer, retirer un bloc. Des fonctions pures,
// qui rendent une page neuve et laissent l'ancienne intacte : c'est ce qui permet d'annuler et de refaire.
//
// Une liste de blocs se nomme par sa « place » : 'page', l'id d'une section, ou '<id de colonnes>:<numéro de colonne>'.
import { ancreDe, idBloc, tousLesBlocs, type Bloc, type Page, type TypeBloc } from './pages';

export type Place = string;
export interface Position { place: Place; index: number; total: number }

// Applique une transformation à chaque liste de blocs de la page, des plus profondes à la racine.
function transformer(page: Page, f: (blocs: Bloc[], place: Place) => Bloc[]): Page {
  const aller = (blocs: Bloc[], place: Place): Bloc[] => f(blocs.map((b): Bloc => {
    if (b.type === 'section') return { ...b, blocks: aller(b.blocks, b.id) };
    if (b.type === 'columns') return { ...b, cols: b.cols.map((c, i) => aller(c, `${b.id}:${i}`)) };
    return b;
  }), place);
  return { ...page, blocks: aller(page.blocks, 'page') };
}

/** Toutes les places de la page, avec leur nom, pour « Move to » et pour savoir où ajouter. */
export function places(page: Page): { place: Place; nom: string; blocs: Bloc[] }[] {
  const liste: { place: Place; nom: string; blocs: Bloc[] }[] = [{ place: 'page', nom: 'Page', blocs: page.blocks }];
  let sections = 0, colonnes = 0;
  const aller = (blocs: Bloc[]) => {
    for (const b of blocs) {
      if (b.type === 'section') { liste.push({ place: b.id, nom: `Section ${++sections}`, blocs: b.blocks }); aller(b.blocks); }
      if (b.type === 'columns') { const n = ++colonnes; b.cols.forEach((c, i) => { liste.push({ place: `${b.id}:${i}`, nom: `Columns ${n}, column ${i + 1}`, blocs: c }); aller(c); }); }
    }
  };
  aller(page.blocks);
  return liste;
}

export function positionDe(page: Page, id: string): Position | null {
  for (const p of places(page)) {
    const index = p.blocs.findIndex((b) => b.id === id);
    if (index >= 0) return { place: p.place, index, total: p.blocs.length };
  }
  return null;
}

/** Une section ne va qu'à la racine, des colonnes ne vont pas dans des colonnes. */
export function peutAller(type: TypeBloc, place: Place): boolean {
  if (type === 'section') return place === 'page';
  if (type === 'columns') return !place.includes(':');
  return true;
}

export function inserer(page: Page, place: Place, index: number, bloc: Bloc): Page {
  if (!peutAller(bloc.type, place)) return page;
  return transformer(page, (blocs, p) => (p === place ? [...blocs.slice(0, index), bloc, ...blocs.slice(index)] : blocs));
}

export function modifier(page: Page, id: string, champs: Record<string, unknown>): Page {
  return transformer(page, (blocs) => (blocs.some((b) => b.id === id) ? blocs.map((b) => (b.id === id ? ({ ...b, ...champs, id: b.id, type: b.type } as Bloc) : b)) : blocs));
}

export function retirer(page: Page, id: string): Page {
  return transformer(page, (blocs) => blocs.filter((b) => b.id !== id));
}

export function deplacer(page: Page, id: string, sens: -1 | 1): Page {
  return transformer(page, (blocs) => {
    const i = blocs.findIndex((b) => b.id === id), j = i + sens;
    if (i < 0 || j < 0 || j >= blocs.length) return blocs;
    const r = [...blocs];
    [r[i], r[j]] = [r[j], r[i]];
    return r;
  });
}

const trouver = (page: Page, id: string): Bloc | null => {
  for (const p of places(page)) { const b = p.blocs.find((x) => x.id === id); if (b) return b; }
  return null;
};

/** Envoie un bloc à la fin d'une autre place (une section, une colonne, la page). */
export function envoyer(page: Page, id: string, place: Place): Page {
  const bloc = trouver(page, id);
  if (!bloc || place === id || place.startsWith(`${id}:`) || !peutAller(bloc.type, place)) return page;
  const sans = retirer(page, id);
  const cible = places(sans).find((p) => p.place === place);
  return cible ? inserer(sans, place, cible.blocs.length, bloc) : page;
}

/** Le même bloc avec des identifiants neufs, jusque dans ses blocs intérieurs. Un bouton ou un lien qui descendait dans ce
 *  bloc descend dans la copie. */
export function copier(b: Bloc): Bloc {
  const ids = new Map([...tousLesBlocs([b])].map((x) => [x.id, idBloc()]));
  const neuf = (id: string) => ids.get(id) ?? id;
  const ancres = new RegExp(`\\(#${ancreDe('([a-z0-9]+)')}\\)`, 'g');
  return JSON.parse(JSON.stringify(b), (cle, v) => (typeof v !== 'string' ? v : cle === 'id' || cle === 'block' ? neuf(v) : v.replace(ancres, (_, id: string) => `(#${ancreDe(neuf(id))})`))) as Bloc;
}

export function dupliquer(page: Page, id: string): { page: Page; id: string | null } {
  const pos = positionDe(page, id), bloc = trouver(page, id);
  if (!pos || !bloc || bloc.type === 'checkout' || bloc.type === 'offer' || bloc.type === 'receipt') return { page, id: null };
  const copie = copier(bloc);
  return { page: inserer(page, pos.place, pos.index + 1, copie), id: copie.id };
}

/**
 * Où poser un bloc neuf : juste après le bloc choisi ; dans le bloc choisi s'il en contient d'autres ; sinon à la fin de
 * la page. Un type qui n'a pas le droit d'être là remonte jusqu'à la première place qui l'accepte.
 */
export function ouAjouter(page: Page, choisi: string | null, type: TypeBloc): { place: Place; index: number } {
  const fin = { place: 'page', index: page.blocks.length };
  const b = choisi ? trouver(page, choisi) : null;
  if (!b) return fin;
  if (b.type === 'section' && peutAller(type, b.id)) return { place: b.id, index: b.blocks.length };
  if (b.type === 'columns' && peutAller(type, `${b.id}:0`)) return { place: `${b.id}:0`, index: b.cols[0].length };
  let pos = positionDe(page, b.id);
  while (pos) {
    if (peutAller(type, pos.place)) return { place: pos.place, index: pos.index + 1 };
    pos = positionDe(page, pos.place.split(':')[0]);
  }
  return fin;
}

/** Ce qu'on tient en glissant : un bloc de la page, ou un genre de bloc neuf pris dans « Add ». */
export type Tenu = { id: string } | { type: TypeBloc };

/** Les mêmes règles que les boutons ; en plus, un bloc ne se dépose pas dans lui-même. */
export function peutDeposer(page: Page, tenu: Tenu, place: Place): boolean {
  if ('type' in tenu) return peutAller(tenu.type, place);
  const b = trouver(page, tenu.id);
  return !!b && peutAller(b.type, place) && !places({ ...page, blocks: [b] }).slice(1).some((p) => p.place === place);
}

/** Dépose un bloc de la page à `index` dans une place ; l'index se compte tant que le bloc est encore où il était. */
export function deposer(page: Page, id: string, place: Place, index: number): Page {
  const de = positionDe(page, id), bloc = trouver(page, id), cible = places(page).find((p) => p.place === place);
  if (!de || !bloc || !cible || !peutDeposer(page, { id }, place)) return page;
  const i = Math.min(Math.max(0, index), cible.blocs.length), ici = de.place === place;
  if (ici && (i === de.index || i === de.index + 1)) return page;
  return inserer(retirer(page, id), place, ici && de.index < i ? i - 1 : i, bloc);
}
