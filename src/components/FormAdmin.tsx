'use client';
// Un formulaire du panel admin : envoie l'action, affiche son résultat sous le bouton.
import { useActionState, useEffect, type ReactNode } from 'react';
import { useFermerAjout } from './Ajout';
import BoutonEnvoi from './BoutonEnvoi';

type Etat = { ok?: string; erreur?: string };

export default function FormAdmin({ action, children, bouton = 'Enregistrer', enCours = 'Enregistrement…', autres }: { action: (e: Etat, f: FormData) => Promise<Etat>; children: ReactNode; bouton?: string; enCours?: string; autres?: ReactNode }) {
  const [etat, agir] = useActionState(action, {} as Etat);
  // Dans un formulaire d'ajout replié (Ajout), un ajout réussi le referme : l'élément apparaît dans la liste.
  const fermer = useFermerAjout();
  useEffect(() => { if (etat.ok && fermer) fermer(); }, [etat, fermer]);
  return (
    <form action={agir} className="form">
      {children}
      {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      {etat.ok ? <p className="message ok" role="status">{etat.ok}</p> : null}
      <div className="pied-form">{autres}<BoutonEnvoi enCours={enCours}>{bouton}</BoutonEnvoi></div>
    </form>
  );
}
