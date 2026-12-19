'use client';
// Un formulaire de réglages : comme FormAdmin, mais une erreur n'efface rien de ce qui a été saisi.
import { startTransition, useActionState, type FormEvent, type ReactNode } from 'react';

type Etat = { ok?: string; erreur?: string };

export default function FormReglages({ action, champs, children, bouton = 'Save' }: {
  action: (e: Etat, f: FormData) => Promise<Etat>; champs: Record<string, string>; children: ReactNode; bouton?: string;
}) {
  const [etat, agir, attend] = useActionState(action, {} as Etat);
  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    startTransition(() => agir(f));
  };
  return (
    <form action={agir} onSubmit={envoyer} className="form">
      {Object.entries(champs).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      {etat.erreur && !attend ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      {etat.ok && !attend ? <p className="message ok" role="status">{etat.ok}</p> : null}
      <div className="pied-form"><button type="submit" className="btn primaire" disabled={attend}>{attend ? 'Saving…' : bouton}</button></div>
    </form>
  );
}
