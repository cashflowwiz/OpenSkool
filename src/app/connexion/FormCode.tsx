'use client';
// La connexion d'un site qui ne peut pas encore envoyer d'e-mail : l'adresse de son administrateur et le code d'installation.
import { useActionState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { garderSaisie } from '@/components/garderSaisie';
import { connexionParCode } from './actions';

export default function FormCode({ suite }: { suite: string }) {
  const [etat, agir] = useActionState(connexionParCode, {} as { erreur?: string });
  return (
    <form action={agir} onSubmit={garderSaisie(agir)} className="form">
      <input type="hidden" name="suite" value={suite} />
      <label className="champ"><span>Email address</span><input className="input" type="email" name="email" required autoComplete="username" autoFocus inputMode="email" /></label>
      <label className="champ"><span>Setup code</span><input className="input" type="password" name="code" required autoComplete="current-password" /></label>
      {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      <BoutonEnvoi className="btn primaire lg plein" enCours="Checking…">Log in</BoutonEnvoi>
    </form>
  );
}
