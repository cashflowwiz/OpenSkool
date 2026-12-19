'use client';
// La confirmation d'une suppression ou d'un arrêt, une seule pour tout l'espace (règle de forme du 16/12/2026) : « Supprimer » se
// remplace, sur sa propre ligne, par la question, « Annuler » et le bouton rouge. Rien ne flotte ni ne déborde sur
// ce qui suit ; un clic sur Annuler remet le lien.
import { useState } from 'react';
import BoutonEnvoi from './BoutonEnvoi';

export default function Confirmer({ action, champs, label = 'Delete', question = 'Delete for good?', oui, enCours = /^delete/i.test(label) ? 'Deleting…' : 'One moment…', classe }: {
  action: (f: FormData) => void | Promise<void>;
  champs: Record<string, string>;
  label?: string;
  question?: string;
  /** Le bouton qui confirme, quand il ne redit pas le lien, et son mot d'attente, pour autre chose qu'une suppression. */
  oui?: string;
  enCours?: string;
  /** L'allure du lien « Supprimer » là où il se trouve (outils d'un commentaire, lien discret, bouton). */
  classe?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  if (!ouvert) return <button type="button" className={classe} onClick={() => setOuvert(true)}>{label}</button>;
  return (
    <form action={action} className="confirmer">
      {Object.entries(champs).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <span>{question}</span>
      <button type="button" className="btn sm" onClick={() => setOuvert(false)}>Cancel</button>
      <BoutonEnvoi className="btn danger sm" enCours={enCours}>{oui ?? label}</BoutonEnvoi>
    </form>
  );
}
