'use client';
// Un formulaire replié derrière son bouton : il ne s'ouvre qu'au clic (« + » pour un ajout, `geste` pour modifier),
// se referme par « Annuler » ou une fois l'ajout réussi (FormAdmin le prévient par le contexte).
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Plus } from './icones';

const Fermer = createContext<(() => void) | null>(null);
export const useFermerAjout = () => useContext(Fermer);

export default function Ajout({ label, titre, children, carte = true, geste = false }: { label: string; titre?: string; children: ReactNode; carte?: boolean; geste?: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  if (!ouvert) {
    return <button type="button" className={geste ? 'btn sm' : 'btn ajout-ouvrir'} onClick={() => setOuvert(true)}>{geste ? null : <Plus size={16} />}{label}</button>;
  }
  return (
    <Fermer.Provider value={() => setOuvert(false)}>
      <div className={carte ? 'carte pad ajout-ouvert' : 'ajout-ouvert'}>
        <div className="ligne" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{titre ?? label}</b>
          <button type="button" className="btn discret sm" onClick={() => setOuvert(false)}>Cancel</button>
        </div>
        {children}
      </div>
    </Fermer.Provider>
  );
}
