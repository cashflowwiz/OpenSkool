'use client';
// L'essai sur un contact choisi : on le cherche, on lance, on lit ce qui s'est passé à chaque étape.
import { useEffect, useState, useTransition } from 'react';
import { phraseStatut } from '@/lib/studio/automatisations/phrases';
import { chercherPersonnes, essayerSur } from '@/app/studio/automatisations/actions';

type Personne = Awaited<ReturnType<typeof chercherPersonnes>>[number];
type Resultat = Exclude<Awaited<ReturnType<typeof essayerSur>>, { erreur: string }>;

export default function PanneauEssai({ automatisation, preparer }: { automatisation: string; preparer: () => Promise<boolean> }) {
  const [texte, setTexte] = useState('');
  const [liste, setListe] = useState<Personne[] | null>(null);
  const [choisie, setChoisie] = useState<Personne | null>(null);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, lancer] = useTransition();

  useEffect(() => {
    let vivant = true;
    const t = setTimeout(async () => { const r = await chercherPersonnes(texte); if (vivant) setListe(r); }, texte ? 250 : 0);
    return () => { vivant = false; clearTimeout(t); };
  }, [texte]);

  const essayer = () => lancer(async () => {
    setErreur(''); setResultat(null);
    if (!choisie) return;
    if (!(await preparer())) { setErreur('Save your changes first.'); return; }
    const r = await essayerSur(automatisation, choisie.id);
    if ('erreur' in r) setErreur(r.erreur); else setResultat(r);
  });

  return (
    <>
      <label className="champ"><span>Contact</span>
        <input className="input" type="search" placeholder="Name or email" value={texte} onChange={(e) => { setTexte(e.target.value); setChoisie(null); }} />
      </label>
      <div className="auto-choix" role="listbox" aria-label="Contacts">
        {liste?.map((p) => (
          <button key={p.id} type="button" role="option" aria-selected={choisie?.id === p.id} onClick={() => { setChoisie(p); setResultat(null); }}>
            <b>{p.nom}</b>{p.email && p.email !== p.nom ? <small>{p.email}</small> : null}
          </button>
        ))}
        {liste && !liste.length ? <p className="muted small">No contact found.</p> : null}
      </div>
      <p className="muted small">Emails, SMS and changes are real for this contact. Waits are skipped.</p>
      <button type="button" className="btn" disabled={!choisie || enCours} onClick={essayer}>{enCours ? 'Testing…' : choisie ? `Test on ${choisie.nom}` : 'Choose a contact'}</button>
      {erreur ? <p className="message erreur" role="alert">{erreur}</p> : null}
      {resultat ? (
        <ol className="auto-parcours" aria-live="polite">
          {resultat.etapes.map((e) => <li key={e.id}><b>{e.titre}</b><small>{phraseStatut(e.statut, e.detail)}</small></li>)}
          <li><b>{resultat.fini ? 'End of the test' : 'Still running'}</b></li>
        </ol>
      ) : null}
    </>
  );
}
