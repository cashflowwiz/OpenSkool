// Une règle du compte, montée en automatisation. La lecture la monte avec les identifiants de là-bas, pour la nommer et
// voir ce qui lui manquera ; l'écriture, avec ceux d'ici. Sans base ni réseau : `trouver` sait où chercher.
import 'server-only';
import { DECLENCHEURS, LIMITES, nouvelId, TYPES_ETAPE, type Choix, type Declencheur, type Etape } from '../automatisations/modele';
import { phraseEtape, phraseEvenement } from '../automatisations/phrases';
import { Carnet, type Code, type Note } from './phrases';
import { couper, type Cible, type RegleLue } from './traduire';

export type Trouver = (c: Cible) => Promise<{ id: string; tunnel?: string } | null>;
const ACTIONS = new Map<string, string>(TYPES_ETAPE.flatMap((g) => g.types.map((t) => [t.type, t.label])));

/** Ce qu'une règle désigne peut manquer. Un filtre vide voudrait dire « n'importe lequel » : le déclencheur ou l'action ne
 *  suit pas, et c'est noté. */
export async function monter(r: RegleLue, trouver: Trouver, carnet: Carnet): Promise<{ triggers: Declencheur[]; steps: Etape[] }> {
  const triggers: Declencheur[] = [], steps: Etape[] = [];
  if (r.declencheurs.length > LIMITES.declencheurs || r.actions.length > LIMITES.etapes) carnet.noter('regle_longue');
  for (const d of r.declencheurs.slice(0, LIMITES.declencheurs)) {
    const c = d.cible ? await trouver(d.cible) : null;
    if (!c) { carnet.noter('regle_cible', DECLENCHEURS[d.type].label); continue; }
    const cours = d.cours ? await trouver({ quoi: 'course', id: d.cours }) : null;
    triggers.push({ type: d.type, filter: { ...(c.tunnel ? { funnel_id: c.tunnel } : {}), ...(cours ? { course_id: cours.id } : {}), [d.cle!]: c.id } });
  }
  for (const a of r.actions.slice(0, LIMITES.etapes)) {
    const id = nouvelId();
    if (!('cible' in a)) { steps.push({ id, ...a }); continue; }
    const c = await trouver(a.cible);
    if (!c) { carnet.noter('regle_cible', ACTIONS.get(a.type)); continue; }
    steps.push(a.type === 'give_course' ? { id, type: a.type, course_id: c.id, welcome: false } : a.type === 'add_tag' || a.type === 'remove_tag' ? { id, type: a.type, tag_id: c.id } : { id, type: a.type, sequence_id: c.id });
  }
  return { triggers, steps };
}

/** Une règle n'a pas de nom là-bas : on la nomme par ce qu'elle fait, ou par ce qui lui manque. */
export function nommer({ triggers, steps }: { triggers: Declencheur[]; steps: Etape[] }, noms: Choix, notes: Note[]): string {
  const quand = notes.find((n) => n.c === 'regle_declencheur' || n.c === 'regle_cible')?.v, quoi = notes.findLast((n) => n.c === 'regle_action' || n.c === 'regle_cible')?.v;
  return couper(`${triggers.length ? phraseEvenement(triggers[0], noms) : quand ?? '…'} → ${steps.length ? phraseEtape(steps[0], noms, steps).titre : quoi ?? '…'}${steps.length > 1 ? `, +${steps.length - 1}` : ''}`, 120);
}

const MANQUES = new Set<string>(['regle_declencheur', 'regle_action', 'regle_cible'] satisfies Code[]);
/** Les notes d'une règle qu'on ne peut pas créer : s'il ne lui manquait rien, c'est qu'elle était vide. */
export const sansRien = (notes: Note[]): Note[] => (notes.some((n) => MANQUES.has(n.c)) ? notes : [...notes, { c: 'regle_vide' satisfies Code }]);
