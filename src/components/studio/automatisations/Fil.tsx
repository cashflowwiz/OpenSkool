'use client';
// Le fil vertical, du déclencheur à la fin. Entre deux étapes, un bouton pour en ajouter une, ou pour y poser celle
// qu'on déplace. Un si/sinon ouvre deux fils côte à côte (l'un sous l'autre sur téléphone), puis le fil reprend.
import { Fragment } from 'react';
import { Plus } from '@/components/icones';
import { aplatir, FIL, place, trouver, type Lieu } from '@/lib/studio/automatisations/arbre';
import type { Declencheur, Etape } from '@/lib/studio/automatisations/modele';
import { phraseEtape, phraseEvenement } from '@/lib/studio/automatisations/phrases';
import type { Probleme } from '@/lib/studio/automatisations/problemes';
import { useDonnees } from './Champs';
import IconeEtape from './Icones';

export interface Geste {
  choisie: string | null;
  /** L'étape en cours de déplacement. */
  deplacee: string | null;
  choisir: (id: string) => void;
  ouvrirDeclencheurs: () => void;
  ajouter: (lieu: Lieu, i: number) => void;
  poser: (lieu: Lieu, i: number) => void;
  /** Où s'ajoutera la prochaine étape, pour marquer le bouton ouvert. */
  ajout: { lieu: Lieu; i: number } | null;
}

const memeLieu = (a: Lieu, b: Lieu) => a.parent === b.parent && (a.parent === null || a.branche === b.branche);

function Jonction({ lieu, i, g }: { lieu: Lieu; i: number; g: Geste }) {
  const { etapes } = useDonnees();
  if (g.deplacee) {
    const e = trouver(etapes, g.deplacee), d = place(etapes, g.deplacee);
    const dedans = e?.type === 'if' && lieu.parent !== null && (lieu.parent === e.id || Boolean(trouver([...e.yes, ...e.no], lieu.parent)));
    const surPlace = d && memeLieu(d.lieu, lieu) && (i === d.i || i === d.i + 1);
    return (
      <div className="auto-jonction">
        {dedans || surPlace ? null : <button type="button" className="btn sm auto-ici" onClick={() => g.poser(lieu, i)}>Move here</button>}
      </div>
    );
  }
  const ouvert = g.ajout && memeLieu(g.ajout.lieu, lieu) && g.ajout.i === i;
  return (
    <div className="auto-jonction">
      <button type="button" className="auto-plus" aria-label="Add a step here" aria-pressed={Boolean(ouvert)} onClick={() => g.ajouter(lieu, i)}><Plus size={14} /></button>
    </div>
  );
}

function Carte({ icone, titre, detail, problemes, nombre, choisie, deplacee, onClick }: {
  icone: React.ReactNode; titre: string; detail?: string; problemes: string[]; nombre?: number; choisie: boolean; deplacee?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" className={`carte auto-carte${deplacee ? ' deplacee' : ''}`} aria-pressed={choisie} onClick={onClick}>
      <span className="auto-icone">{icone}</span>
      <span className="auto-carte-t">
        <b>{titre}</b>
        {detail ? <small>{detail}</small> : null}
        {problemes.map((p, i) => <em key={i}>{p}</em>)}
      </span>
      {nombre ? <span className="badge tnum" title={`${nombre} ${nombre === 1 ? 'person is' : 'people are'} at this step`}>{nombre} here</span> : null}
    </button>
  );
}

function ListeEtapes({ etapes, lieu, g, problemes, compte }: { etapes: Etape[]; lieu: Lieu; g: Geste; problemes: Probleme[]; compte: Record<string, number> }) {
  const { choix, etapes: toutes } = useDonnees();
  return (
    <div className="auto-fil">
      <Jonction lieu={lieu} i={0} g={g} />
      {etapes.map((e, i) => {
        const { titre, detail } = phraseEtape(e, choix, toutes);
        return (
          <Fragment key={e.id}>
            <Carte icone={<IconeEtape type={e.type} />} titre={titre} detail={detail} choisie={g.choisie === e.id} deplacee={g.deplacee === e.id}
              problemes={problemes.filter((p) => p.etape === e.id).map((p) => p.message)} nombre={compte[e.id]} onClick={() => g.choisir(e.id)} />
            {e.type === 'if' ? (
              <div className="auto-branches">
                {(['yes', 'no'] as const).map((b) => (
                  <section key={b} aria-label={`${b === 'yes' ? 'Yes' : 'No'}: ${titre}`}>
                    <span className="badge auto-branche">{b === 'yes' ? 'Yes' : 'No'}</span>
                    <ListeEtapes etapes={e[b]} lieu={{ parent: e.id, branche: b }} g={g} problemes={problemes} compte={compte} />
                  </section>
                ))}
              </div>
            ) : null}
            <Jonction lieu={lieu} i={i + 1} g={g} />
          </Fragment>
        );
      })}
    </div>
  );
}

export default function Fil({ declencheurs, g, declencheursOuverts, problemes, compte }: { declencheurs: Declencheur[]; g: Geste; declencheursOuverts: boolean; problemes: Probleme[]; compte: Record<string, number> }) {
  const { choix, etapes } = useDonnees();
  // Un départ sans étape se lit sur la carte du déclencheur ; « Add a step. » se lit au bout du fil.
  const duDepart = problemes.filter((p) => p.etape === null && p.message !== 'Add a step.').map((p) => p.message);
  return (
    <div className="auto-toile">
      <div className="auto-fil racine">
        <Carte icone={<IconeEtape type="trigger" />} titre={declencheurs.length ? `When: ${phraseEvenement(declencheurs[0], choix)}` : 'Choose what starts it'}
          detail={declencheurs.length > 1 ? declencheurs.slice(1).map((d) => `or: ${phraseEvenement(d, choix)}`).join('\n') : undefined}
          problemes={duDepart} choisie={declencheursOuverts} onClick={g.ouvrirDeclencheurs} />
        <ListeEtapes etapes={etapes} lieu={FIL} g={g} problemes={problemes} compte={compte} />
        <span className="badge auto-bout">{aplatir(etapes).length ? 'End' : 'Add a step'}</span>
      </div>
    </div>
  );
}
