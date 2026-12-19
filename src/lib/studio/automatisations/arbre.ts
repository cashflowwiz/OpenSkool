// L'arbre des étapes : y trouver, insérer, déplacer, et dire ce qui suit. Toutes ces fonctions rendent un nouvel arbre
// sans toucher à l'ancien. Le moteur et l'éditeur lisent le même ordre.
import { nouvelId, type Etape } from './modele';

/** Une liste d'étapes : le fil principal (parent null) ou une branche d'un si/sinon. */
export interface Lieu { parent: string | null; branche: 'yes' | 'no' }
export const FIL: Lieu = { parent: null, branche: 'yes' };

export function aplatir(etapes: Etape[]): Etape[] {
  return etapes.flatMap((e) => (e.type === 'if' ? [e, ...aplatir(e.yes), ...aplatir(e.no)] : [e]));
}

export const trouver = (etapes: Etape[], id: string | null | undefined): Etape | null => (id ? aplatir(etapes).find((e) => e.id === id) ?? null : null);

// Le chemin d'une étape : à chaque niveau, sa liste et sa place. Le dernier élément est l'étape elle-même.
interface Maillon { liste: Etape[]; i: number; lieu: Lieu }
function chemin(etapes: Etape[], id: string, lieu: Lieu = FIL): Maillon[] | null {
  for (const [i, e] of etapes.entries()) {
    const ici = { liste: etapes, i, lieu };
    if (e.id === id) return [ici];
    if (e.type !== 'if') continue;
    for (const branche of ['yes', 'no'] as const) {
      const suite = chemin(e[branche], id, { parent: e.id, branche });
      if (suite) return [ici, ...suite];
    }
  }
  return null;
}

export function place(etapes: Etape[], id: string): { lieu: Lieu; i: number } | null {
  const c = chemin(etapes, id)?.at(-1);
  return c ? { lieu: c.lieu, i: c.i } : null;
}

// Les étapes qui viennent après, dans l'ordre : le reste de la liste, puis, en remontant, ce qui suit chaque si/sinon.
export function suivantes(etapes: Etape[], id: string): string[] {
  const c = chemin(etapes, id);
  return c ? [...c].reverse().flatMap((m) => m.liste.slice(m.i + 1).map((e) => e.id)) : [];
}
export const suivante = (etapes: Etape[], id: string): string | null => suivantes(etapes, id)[0] ?? null;

// « position » est-elle avant « but » ? La branche opposée d'un même si/sinon n'est pas avant : on n'y passe pas.
export function enAmont(etapes: Etape[], position: string, but: string): boolean {
  const a = chemin(etapes, position), b = chemin(etapes, but);
  if (!a || !b) return false;
  for (const [n, m] of b.entries()) {
    const x = a[n];
    if (!x || x.liste !== m.liste) return false;
    if (x.i !== m.i) return x.i < m.i;
    if (n === a.length - 1) return n < b.length - 1; // le si/sinon qui contient le but
  }
  return false;
}

function surListe(etapes: Etape[], lieu: Lieu, f: (l: Etape[]) => Etape[]): Etape[] {
  if (lieu.parent === null) return f(etapes);
  return etapes.map((e) => {
    if (e.type !== 'if') return e;
    if (e.id === lieu.parent) return { ...e, [lieu.branche]: f(e[lieu.branche]) };
    return { ...e, yes: surListe(e.yes, lieu, f), no: surListe(e.no, lieu, f) };
  });
}

export const inserer = (etapes: Etape[], lieu: Lieu, i: number, e: Etape): Etape[] => surListe(etapes, lieu, (l) => [...l.slice(0, i), e, ...l.slice(i)]);

export function remplacer(etapes: Etape[], id: string, par: Etape): Etape[] {
  return etapes.map((e) => (e.id === id ? par : e.type === 'if' ? { ...e, yes: remplacer(e.yes, id, par), no: remplacer(e.no, id, par) } : e));
}

export function supprimer(etapes: Etape[], id: string): Etape[] {
  return etapes.filter((e) => e.id !== id).map((e) => (e.type === 'if' ? { ...e, yes: supprimer(e.yes, id), no: supprimer(e.no, id) } : e));
}

// Déplace une étape (avec ses branches) ; l'étape garde son identifiant. Impossible à l'intérieur d'elle-même.
export function deplacer(etapes: Etape[], id: string, lieu: Lieu, i: number): Etape[] {
  const e = trouver(etapes, id), d = place(etapes, id);
  if (!e || !d || lieu.parent === id || (lieu.parent && e.type === 'if' && trouver([...e.yes, ...e.no], lieu.parent))) return etapes;
  const memeListe = d.lieu.parent === lieu.parent && (lieu.parent === null || d.lieu.branche === lieu.branche);
  return inserer(supprimer(etapes, id), lieu, memeListe && d.i < i ? i - 1 : i, e);
}

// Une copie juste après l'original, avec de nouveaux identifiants ; ce qui visait un e-mail copié vise sa copie.
export function dupliquer(etapes: Etape[], id: string): { etapes: Etape[]; copie: string } | null {
  const e = trouver(etapes, id), d = place(etapes, id);
  if (!e || !d) return null;
  const copie = renommer([e])[0];
  return { etapes: inserer(etapes, d.lieu, d.i + 1, copie), copie: copie.id };
}

export function renommer(etapes: Etape[]): Etape[] {
  const noms = new Map(aplatir(etapes).map((e) => [e.id, nouvelId()]));
  // Chaque identifiant est remplacé partout où il apparaît : id d'une étape, email_step d'un filtre ou d'une condition.
  const passer = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(passer);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (k === 'id' || k === 'email_step') && typeof x === 'string' ? noms.get(x) ?? x : passer(x)]));
  };
  return passer(etapes) as Etape[];
}
