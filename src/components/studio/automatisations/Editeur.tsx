'use client';
// L'éditeur d'une automatisation : le fil à gauche, les réglages de ce qu'on y choisit à droite (en bas sur téléphone).
// Rien ne part tant qu'on n'a pas enregistré ; ce qui manque est signalé sur les cartes au fur et à mesure.
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Croix } from '@/components/icones';
import { aplatir, deplacer, dupliquer, inserer, remplacer, supprimer, trouver, type Lieu } from '@/lib/studio/automatisations/arbre';
import { etapeVide, LIMITES, TYPES_ETAPE, type Choix, type Declencheur, type Etape, type TypeEtape } from '@/lib/studio/automatisations/modele';
import { phraseEtape } from '@/lib/studio/automatisations/phrases';
import { problemes as chercherProblemes } from '@/lib/studio/automatisations/problemes';
import { allumer, enregistrer } from '@/app/studio/automatisations/actions';
import { ChampsEvenement, Donnees } from './Champs';
import Fil, { type Geste } from './Fil';
import IconeEtape from './Icones';
import PanneauEssai from './PanneauEssai';
import ReglagesEtape from './ReglagesEtape';

type Vue = { genre: 'etape'; id: string } | { genre: 'ajout'; lieu: Lieu; i: number } | { genre: 'declencheurs' } | { genre: 'problemes' } | { genre: 'essai' } | null;

export default function Editeur({ automatisation, choix: choixInitial, compte, fuseau, emailEquipe }: {
  automatisation: { id: string; active: boolean; version: number; triggers: Declencheur[]; steps: Etape[] };
  choix: Choix; compte: Record<string, number>; fuseau: string; emailEquipe: string;
}) {
  const { id } = automatisation;
  const routeur = useRouter();
  const [choix, setChoix] = useState(choixInitial);
  const [declencheurs, setDeclencheurs] = useState(automatisation.triggers);
  const [etapes, setEtapes] = useState(automatisation.steps);
  const [active, setActive] = useState(automatisation.active);
  const [vue, setVue] = useState<Vue>(automatisation.triggers.length ? null : { genre: 'declencheurs' });
  const [deplacee, setDeplacee] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; erreur?: string }>({});
  const [enCours, lancer] = useTransition();
  const version = useRef(automatisation.version);
  const etat = useMemo(() => JSON.stringify([declencheurs, etapes]), [declencheurs, etapes]);
  const [enregistre, setEnregistre] = useState(etat);
  const modifie = etat !== enregistre;

  const manques = useMemo(() => chercherProblemes({ id, triggers: declencheurs, steps: etapes }, choix, fuseau), [id, declencheurs, etapes, choix, fuseau]);
  const donnees = useMemo(() => ({
    choix, etapes, fuseau,
    ajouterTag: (t: { id: string; name: string }) => setChoix((c) => (c.tags.some((x) => x.id === t.id) ? c : { ...c, tags: [...c.tags, t].sort((a, b) => a.name.localeCompare(b.name)) })),
  }), [choix, etapes, fuseau]);

  const ouvrir = useCallback((v: Vue) => { setVue(v); setASupprimer(false); setDeplacee(null); }, []);
  const fermer = useCallback(() => ouvrir(null), [ouvrir]);

  // Quitter la page avec des changements non enregistrés se confirme.
  useEffect(() => {
    if (!modifie) return;
    const avant = (e: BeforeUnloadEvent) => e.preventDefault();
    const clic = (e: MouseEvent) => {
      const lien = (e.target as Element | null)?.closest?.('a[href]');
      if (lien && !e.metaKey && !e.ctrlKey && lien.getAttribute('target') !== '_blank' && !window.confirm('Leave without saving your changes?')) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', avant);
    document.addEventListener('click', clic, true);
    return () => { window.removeEventListener('beforeunload', avant); document.removeEventListener('click', clic, true); };
  }, [modifie]);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [fermer]);

  // Un refus s'efface dès qu'on corrige.
  useEffect(() => { setMessage((m) => (m.erreur ? {} : m)); }, [etat]);

  // Vrai quand ce qui est à l'écran est enregistré.
  const sauver = async (): Promise<boolean> => {
    if (!modifie) return true;
    const envoye = etat;
    const r = await enregistrer(id, version.current, { triggers: declencheurs, steps: etapes });
    if ('erreur' in r) { setMessage({ erreur: r.erreur }); if (r.problemes?.length) ouvrir({ genre: 'problemes' }); return false; }
    version.current = r.version;
    setEnregistre(envoye);
    setMessage({ ok: 'Saved.' });
    return true;
  };
  const basculer = () => lancer(async () => {
    setMessage({});
    if (!active) {
      if (manques.length) { ouvrir({ genre: 'problemes' }); return; }
      if (!(await sauver())) return;
    }
    const r = await allumer(id, !active);
    if (r.erreur) { setMessage({ erreur: r.erreur }); return; }
    setActive(!active);
    setMessage({ ok: active ? 'Turned off. People in it are paused where they are.' : 'Turned on.' });
    routeur.refresh();
  });

  const ajouterEtape = (type: TypeEtape) => {
    if (vue?.genre !== 'ajout') return;
    const e = etapeVide(type);
    if (e.type === 'notify_team') e.to = emailEquipe;
    setEtapes(inserer(etapes, vue.lieu, vue.i, e));
    ouvrir({ genre: 'etape', id: e.id });
  };
  const geste: Geste = {
    choisie: vue?.genre === 'etape' ? vue.id : null,
    deplacee,
    ajout: vue?.genre === 'ajout' ? vue : null,
    choisir: (x) => ouvrir({ genre: 'etape', id: x }),
    ouvrirDeclencheurs: () => ouvrir({ genre: 'declencheurs' }),
    ajouter: (lieu, i) => ouvrir({ genre: 'ajout', lieu, i }),
    poser: (lieu, i) => { if (!deplacee) return; setEtapes(deplacer(etapes, deplacee, lieu, i)); ouvrir({ genre: 'etape', id: deplacee }); },
  };

  const choisie = vue?.genre === 'etape' ? trouver(etapes, vue.id) : null;
  const complet = aplatir(etapes).length >= LIMITES.etapes;
  const titre = vue?.genre === 'ajout' ? 'Add a step' : vue?.genre === 'declencheurs' ? 'What starts it' : vue?.genre === 'problemes' ? 'To fix' : vue?.genre === 'essai' ? 'Test on a contact'
    : choisie ? TYPES_ETAPE.flatMap((g) => g.types).find((t) => t.type === choisie.type)!.label : '';

  return (
    <Donnees.Provider value={donnees}>
      <div className="auto-barre">
        <span className="auto-etat" aria-live="polite">
          {message.erreur ? <span className="message erreur" role="alert">{message.erreur}</span> : modifie ? 'Unsaved changes' : message.ok ?? ''}
        </span>
        {deplacee ? <button type="button" className="btn" onClick={() => setDeplacee(null)}>Cancel the move</button> : (
          <>
            {manques.length ? <button type="button" className="btn discret" onClick={() => ouvrir({ genre: 'problemes' })}>{manques.length} to fix</button> : null}
            <button type="button" className="btn" onClick={() => ouvrir({ genre: 'essai' })}>Test</button>
            <button type="button" className={`btn${!active && !modifie ? ' primaire' : ''}`} disabled={enCours} onClick={basculer}>{active ? 'Turn off' : 'Turn on'}</button>
            {modifie ? <button type="button" className="btn primaire" disabled={enCours} onClick={() => lancer(async () => { setMessage({}); await sauver(); })}>{enCours ? 'Saving…' : 'Save'}</button> : null}
          </>
        )}
      </div>

      <div className="auto-editeur">
        <Fil declencheurs={declencheurs} g={geste} declencheursOuverts={vue?.genre === 'declencheurs'} problemes={manques} compte={compte} />

        <aside className={`carte auto-panneau${vue && !deplacee ? ' ouvert' : ''}`} aria-label={titre || 'Settings of the step'}>
          {!vue || deplacee ? (
            <p className="muted">{deplacee ? 'Choose where to move it.' : 'Choose a step to change it, or press + to add one.'}</p>
          ) : (
            <>
              <div className="auto-panneau-tete"><b>{titre}</b><button type="button" className="auto-retirer" aria-label="Close" onClick={fermer}><Croix size={17} /></button></div>
              <div className="auto-panneau-corps">
                {vue.genre === 'ajout' ? (complet ? <p className="message info">An automation has {LIMITES.etapes} steps at most.</p> : TYPES_ETAPE.map((g) => (
                  <div key={g.groupe} className="auto-types">
                    <span>{g.groupe}</span>
                    {g.types.map((t) => <button key={t.type} type="button" onClick={() => ajouterEtape(t.type)}><IconeEtape type={t.type} />{t.label}</button>)}
                  </div>
                ))) : null}

                {vue.genre === 'declencheurs' ? (
                  <>
                    {declencheurs.map((d, i) => (
                      <fieldset key={i} className="auto-bloc">
                        <legend className="sr">Trigger {i + 1}</legend>
                        <button type="button" className="auto-retirer" aria-label={`Remove trigger ${i + 1}`} onClick={() => setDeclencheurs(declencheurs.filter((_, j) => j !== i))}><Croix size={15} /></button>
                        <ChampsEvenement label={i ? 'Or when' : 'When'} valeur={d} changer={(n) => setDeclencheurs(declencheurs.map((x, j) => (j === i ? n : x)))} />
                      </fieldset>
                    ))}
                    {!declencheurs.length ? <ChampsEvenement label="When" valeur={null} changer={(d) => setDeclencheurs([d])} />
                      : declencheurs.length < LIMITES.declencheurs ? <button type="button" className="btn sm auto-ajouter" onClick={() => setDeclencheurs([...declencheurs, { type: 'tag.added', filter: {} }])}>Add a trigger</button> : null}
                  </>
                ) : null}

                {vue.genre === 'problemes' ? (manques.length ? (
                  <ul className="auto-manques">
                    {manques.map((p, i) => {
                      const e = trouver(etapes, p.etape);
                      return <li key={i}><button type="button" onClick={() => (e ? ouvrir({ genre: 'etape', id: e.id }) : p.message === 'Add a step.' ? ouvrir({ genre: 'ajout', lieu: { parent: null, branche: 'yes' }, i: 0 }) : ouvrir({ genre: 'declencheurs' }))}><b>{e ? phraseEtape(e, choix, etapes).titre : 'Automation'}</b><small>{p.message}</small></button></li>;
                    })}
                  </ul>
                ) : <p className="message ok">Everything is ready.</p>) : null}

                {vue.genre === 'essai' ? <PanneauEssai automatisation={id} preparer={async () => (active && modifie ? false : sauver())} /> : null}

                {choisie ? (
                  <>
                    {manques.filter((p) => p.etape === choisie.id).map((p, i) => <p key={i} className="message erreur">{p.message}</p>)}
                    <ReglagesEtape key={choisie.id} e={choisie} automatisation={id} changer={(n) => setEtapes(remplacer(etapes, n.id, n))} />
                    <div className="auto-outils">
                      {aSupprimer ? (
                        <div className="confirmer">
                          <span>{choisie.type === 'if' && choisie.yes.length + choisie.no.length ? 'Delete it with its branches?' : 'Delete this step?'}</span>
                          <button type="button" className="btn sm" onClick={() => setASupprimer(false)}>Cancel</button>
                          <button type="button" className="btn danger sm" onClick={() => { setEtapes(supprimer(etapes, choisie.id)); fermer(); }}>Delete</button>
                        </div>
                      ) : (
                        <>
                          <button type="button" className="btn sm" disabled={aplatir(etapes).length < 2} onClick={() => setDeplacee(choisie.id)}>Move</button>
                          <button type="button" className="btn sm" disabled={complet} onClick={() => { const r = dupliquer(etapes, choisie.id); if (r) { setEtapes(r.etapes); ouvrir({ genre: 'etape', id: r.copie }); } }}>Duplicate</button>
                          <button type="button" className="btn discret sm" onClick={() => setASupprimer(true)}>Delete</button>
                        </>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            </>
          )}
        </aside>
      </div>
    </Donnees.Provider>
  );
}
