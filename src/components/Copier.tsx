'use client';
// Un champ en lecture seule et son bouton « Copier ».
import { useState } from 'react';

export default function Copier({ valeur }: { valeur: string }) {
  const [fait, setFait] = useState(false);
  return (
    <div className="ligne" style={{ gap: 8 }}>
      <input className="input" readOnly value={valeur} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
      <button type="button" className="btn primaire" onClick={async () => { await navigator.clipboard.writeText(valeur); setFait(true); setTimeout(() => setFait(false), 2000); }}>
        {fait ? 'Copié' : 'Copier'}
      </button>
    </div>
  );
}
