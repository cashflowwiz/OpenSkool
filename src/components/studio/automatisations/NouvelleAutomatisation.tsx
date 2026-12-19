'use client';
// Créer une automatisation : de zéro, ou depuis un modèle dont le nom se remplit tout seul.
import { useState } from 'react';
import FormAdmin from '@/components/FormAdmin';
import { creer } from '@/app/studio/automatisations/actions';

export default function NouvelleAutomatisation({ modeles }: { modeles: { id: string; nom: string; description: string }[] }) {
  const [nom, setNom] = useState('');
  const [touche, setTouche] = useState(false);
  const [choisi, setChoisi] = useState('');
  const choisir = (id: string) => { setChoisi(id); if (!touche) setNom(modeles.find((m) => m.id === id)?.nom ?? ''); };
  const options = [{ id: '', nom: 'From scratch', description: 'An empty automation, for you to build step by step.' }, ...modeles];
  return (
    <FormAdmin action={creer} bouton="Create" enCours="Creating…">
      <fieldset className="auto-modeles">
        <legend className="sr">Start from</legend>
        {options.map((m) => (
          <label key={m.id || 'zero'}>
            <input type="radio" name="template" value={m.id} checked={choisi === m.id} onChange={() => choisir(m.id)} />
            <span><b>{m.nom}</b><small>{m.description}</small></span>
          </label>
        ))}
      </fieldset>
      <label className="champ"><span>Name</span>
        <input className="input" name="name" required pattern=".*\S.*" maxLength={120} value={nom} onChange={(e) => { setNom(e.target.value); setTouche(true); }} />
      </label>
    </FormAdmin>
  );
}
