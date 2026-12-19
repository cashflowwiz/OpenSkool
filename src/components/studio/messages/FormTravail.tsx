'use client';
// Le formulaire d'un texte qu'on écrit longtemps. Avec `auto`, il s'enregistre tout seul (une seconde après la dernière
// frappe, et dès qu'on quitte un champ) ; sinon par ses boutons, et le navigateur prévient avant de perdre un texte.
// Contrairement à FormAdmin, l'enregistrement ne remet jamais les champs à zéro.
import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from 'react';

type Etat = { ok?: string; erreur?: string };

export default function FormTravail({ action, auto = false, pied, children }: { action: (e: Etat, f: FormData) => Promise<Etat>; auto?: boolean; pied?: ReactNode; children: ReactNode }) {
  const [etat, agir, enCours] = useActionState(action, {} as Etat);
  const [modifie, setModifie] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const sale = useRef(false);
  const minuterie = useRef<ReturnType<typeof setTimeout>>(undefined);

  const envoyer = (bouton?: HTMLElement | null) => {
    clearTimeout(minuterie.current);
    if (!form.current) return;
    sale.current = false;
    setModifie(false);
    const f = new FormData(form.current, bouton);
    startTransition(() => agir(f));
  };
  const change = () => {
    sale.current = true;
    setModifie(true);
    if (!auto) return;
    clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => envoyer(), 1000);
  };
  useEffect(() => {
    const avant = (e: BeforeUnloadEvent) => { if (sale.current) e.preventDefault(); };
    window.addEventListener('beforeunload', avant);
    return () => { window.removeEventListener('beforeunload', avant); clearTimeout(minuterie.current); };
  }, []);

  const dit = enCours ? 'Saving…' : modifie ? '' : etat.ok ?? '';
  return (
    <form ref={form} action={agir} className="form" onChange={change}
      // Entrée dans un champ enregistre ; sans cela, le navigateur presserait le premier bouton du formulaire.
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.defaultPrevented) { e.preventDefault(); envoyer(); } }}
      onBlur={() => { if (auto && sale.current) envoyer(); }}
      onSubmit={(e) => { e.preventDefault(); envoyer((e.nativeEvent as SubmitEvent).submitter); }}>
      {children}
      {etat.erreur && !modifie ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      <fieldset className="travail-pied" disabled={enCours}>
        <span className="small muted travail-etat" role="status">{dit}</span>
        {pied}
      </fieldset>
    </form>
  );
}
