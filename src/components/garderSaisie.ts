// Après une action, React vide le formulaire, même quand elle renvoie une erreur : le texte tapé serait perdu.
// Posé en onSubmit à côté de action={agir}, ceci envoie le formulaire sans le vider ; chaque formulaire se vide ou se
// recale lui-même quand l'envoi a réussi. Un bouton qui porte sa propre action (formAction) n'est pas concerné.
import { startTransition, type FormEvent } from 'react';

export const garderSaisie = (agir: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  const bouton = (e.nativeEvent as SubmitEvent).submitter;
  if (bouton?.hasAttribute('formaction')) return;
  e.preventDefault();
  const donnees = new FormData(e.currentTarget, bouton);
  startTransition(() => agir(donnees));
};
