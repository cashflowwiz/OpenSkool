'use client';
// Le formulaire de carte du mode d'essai. Le numéro reste dans le navigateur : seul le scénario qu'il désigne part avec
// la commande (acceptée, refusée, refusée au renouvellement). Aucun champ n'a de nom, rien ne s'envoie par mégarde.
import { useState } from 'react';
import { reprendre } from '@/components/reprendre';
import type { CarteEssai } from '@/lib/studio/ventes/fournisseurs/types';

const CARTES: { numero: string; label: string; cas: CarteEssai }[] = [
  { numero: '4242 4242 4242 4242', label: 'Accepted', cas: 'ok' },
  { numero: '4000 0000 0000 0002', label: 'Declined', cas: 'refus' },
  { numero: '4000 0000 0000 0341', label: 'Declined on renewal', cas: 'renouvellement' },
];
const chiffres = (s: string) => s.replace(/\D/g, '').slice(0, 16);
const grouper = (s: string) => chiffres(s).replace(/(\d{4})(?=\d)/g, '$1 ');

export interface SaisieCarte { numero: string; expire: string; cvc: string }
export const CARTE_VIDE: SaisieCarte = { numero: '', expire: '', cvc: '' };

/** Le scénario désigné par la saisie ; null tant qu'elle est incomplète. Un numéro inconnu est refusé. */
export function scenario(s: SaisieCarte): CarteEssai | null {
  const n = chiffres(s.numero);
  if (n.length < 15 || !/^(0[1-9]|1[0-2])\s?\/\s?\d{2}$/.test(s.expire.trim()) || !/^\d{3,4}$/.test(s.cvc.trim())) return null;
  return CARTES.find((c) => chiffres(c.numero) === n)?.cas ?? 'refus';
}

export default function ChampCarteEssai({ valeur, changer, erreur }: { valeur: SaisieCarte; changer: (suite: (s: SaisieCarte) => SaisieCarte) => void; erreur?: string }) {
  const [touche, setTouche] = useState(false);
  const poser = (x: Partial<SaisieCarte>) => changer((s) => ({ ...s, ...x }));
  const numero = (v: string) => poser({ numero: grouper(v) }), cvc = (v: string) => poser({ cvc: v.replace(/\D/g, '') });
  const expire = (v: string) => poser({ expire: v.replace(/^(\d{2})(\d)/, '$1/$2') });
  return (
    <div className="ve-essai">
      <div className="ve-essai-tete"><b>Test card</b><span>No real charge</span></div>
      <div className="ve-cartes" role="group" aria-label="Fill in a test card">
        {CARTES.map((c) => <button key={c.numero} type="button" onClick={() => { setTouche(true); poser({ numero: c.numero, expire: '12/34', cvc: '123' }); }}>{c.label}</button>)}
      </div>
      <label className="ve-champ" data-faux={erreur && !touche ? '' : undefined}><span>Card number</span>
        <input ref={reprendre(valeur.numero, numero)} inputMode="numeric" autoComplete="off" placeholder="4242 4242 4242 4242" value={valeur.numero} onChange={(e) => { setTouche(true); numero(e.target.value); }} /></label>
      <div className="ve-deux">
        <label className="ve-champ"><span>Expires</span><input ref={reprendre(valeur.expire, expire)} inputMode="numeric" autoComplete="off" placeholder="MM/YY" maxLength={7} value={valeur.expire} onChange={(e) => expire(e.target.value)} /></label>
        <label className="ve-champ"><span>CVC</span><input ref={reprendre(valeur.cvc, cvc)} inputMode="numeric" autoComplete="off" placeholder="123" maxLength={4} value={valeur.cvc} onChange={(e) => cvc(e.target.value)} /></label>
      </div>
    </div>
  );
}
