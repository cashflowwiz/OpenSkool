'use client';
// Un petit bouton qui copie une adresse, à côté de l'adresse elle-même.
import { useState } from 'react';

export default function CopierLien({ valeur, label = 'Copy link' }: { valeur: string; label?: string }) {
  const [fait, setFait] = useState(false);
  return (
    <button type="button" className="btn sm" onClick={async () => { await navigator.clipboard.writeText(valeur); setFait(true); setTimeout(() => setFait(false), 2000); }}>
      {fait ? 'Copied' : label}
    </button>
  );
}
