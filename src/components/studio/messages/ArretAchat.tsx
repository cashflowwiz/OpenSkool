'use client';
// Arrêter la séquence quand le contact achète : jamais, à n'importe quel achat, ou à l'achat des offres choisies.
import { useState } from 'react';
import { reprendreCoche } from '@/components/reprendre';

export default function ArretAchat({ offres, choix, choisies }: { offres: { id: string; name: string }[]; choix: 'non' | 'tout' | 'offres'; choisies: string[] }) {
  const [c, setC] = useState(choix);
  return (
    <fieldset className="champ groupe">
      <legend>Stop when the contact buys</legend>
      {([['non', 'Never'], ['tout', 'Anything'], ['offres', 'One of these offers']] as const).map(([v, l]) => v === 'offres' && !offres.length ? null : (
        <label key={v} className="case"><input ref={reprendreCoche(c === v, () => setC(v))} type="radio" name="arret" value={v} checked={c === v} onChange={() => setC(v)} /><span>{l}</span></label>
      ))}
      {c === 'offres' ? <div className="sous-choix">{offres.map((o) => <label key={o.id} className="case"><input type="checkbox" name="offre" value={o.id} defaultChecked={choisies.includes(o.id)} /><span>{o.name}</span></label>)}</div> : null}
    </fieldset>
  );
}
