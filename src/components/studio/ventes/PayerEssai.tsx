'use client';
// Une carte d'essai à saisir hors du bon de commande : pour une offre acceptée sans carte enregistrée, ou pour remplacer
// celle d'un abonnement.
import { useState, useTransition } from 'react';
import type { Reponse } from '@/app/paiement/actions';
import type { CarteEssai } from '@/lib/studio/ventes/fournisseurs/types';
import ChampCarteEssai, { CARTE_VIDE, scenario } from './ChampCarteEssai';

export default function PayerEssai({ action, bouton }: { action: (carte: CarteEssai) => Promise<Reponse>; bouton: string }) {
  const [carte, setCarte] = useState(CARTE_VIDE);
  const [erreur, setErreur] = useState('');
  const [attend, demarrer] = useTransition();
  return (
    <form className="ve-partie" method="post" onSubmit={(e) => {
      e.preventDefault();
      const cas = scenario(carte);
      if (!cas) { setErreur('Enter a card number, an expiry date and a CVC.'); return; }
      setErreur('');
      demarrer(async () => { const r = await action(cas); if ('url' in r) window.location.assign(r.url); else setErreur(r.erreur); });
    }}>
      <ChampCarteEssai valeur={carte} changer={setCarte} erreur={erreur || undefined} />
      {erreur ? <p className="ve-erreur" role="alert">{erreur}</p> : null}
      <button type="submit" className="ve-btn plein" disabled={attend}>{attend ? 'One moment…' : bouton}</button>
    </form>
  );
}

/** Un bouton qui demande une adresse au serveur puis s'y rend (page du prestataire, paiement du retard). */
export function BoutonAller({ action, label, doux }: { action: () => Promise<Reponse>; label: string; doux?: boolean }) {
  const [erreur, setErreur] = useState('');
  const [attend, demarrer] = useTransition();
  return (
    <>
      <button type="button" className={`ve-btn${doux ? ' doux' : ''}`} disabled={attend} onClick={() => demarrer(async () => { setErreur(''); const r = await action(); if ('url' in r) window.location.assign(r.url); else setErreur(r.erreur); })}>{attend ? 'One moment…' : label}</button>
      {erreur ? <p className="ve-erreur" role="alert" style={{ flexBasis: '100%' }}>{erreur}</p> : null}
    </>
  );
}
