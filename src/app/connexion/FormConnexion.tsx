'use client';
import { useActionState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { connexion, type EtatConnexion } from './actions';

// Avec « invitation » (le jeton d'un lien d'invitation), le compte se crée à la demande et l'accès s'ouvre au code.
export default function FormConnexion({ suite, erreurInitiale, invitation }: { suite: string; erreurInitiale?: string; invitation?: string }) {
  const [etat, agir] = useActionState(connexion, { etape: 'email', email: '', erreur: erreurInitiale } as EtatConnexion);

  if (etat.etape === 'email') {
    return (
      <form action={agir} className="form">
        <input type="hidden" name="suite" value={suite} />
        <input type="hidden" name="intent" value="email" />
        {invitation ? <input type="hidden" name="invitation" value={invitation} /> : null}
        <label className="champ">
          <span>Adresse e-mail</span>
          <input className="input" type="email" name="email" required autoComplete="email" autoFocus defaultValue={etat.email} placeholder="vous@exemple.com" inputMode="email" />
          {invitation ? <small>Vous recevrez un code pour confirmer votre adresse.</small> : <small>Celle utilisée pour votre achat.</small>}
        </label>
        {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
        <BoutonEnvoi className="btn primaire lg plein" enCours="Envoi…">{invitation ? 'Recevoir mon code' : 'Recevoir mon lien de connexion'}</BoutonEnvoi>
      </form>
    );
  }

  return (
    <div className="form">
      <p className="message info">
        {invitation ? <>Un e-mail vient de partir à <b>{etat.email}</b>.</> : <>Si un compte existe pour <b>{etat.email}</b>, un e-mail vient de partir.</>} Cliquez sur son bouton, ou tapez ici son code à 6 chiffres.
      </p>
      <form action={agir} className="form">
        <input type="hidden" name="suite" value={suite} />
        <input type="hidden" name="intent" value="code" />
        {invitation ? <input type="hidden" name="invitation" value={invitation} /> : null}
        <label className="champ">
          <span>Code reçu par e-mail</span>
          <input className="input code-input" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} autoFocus placeholder="000000" />
        </label>
        {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
        {etat.info ? <p className="message ok">{etat.info}</p> : null}
        <BoutonEnvoi className="btn primaire lg plein" enCours="Vérification…">Me connecter</BoutonEnvoi>
      </form>
      <div className="ligne" style={{ justifyContent: 'space-between' }}>
        <form action={agir}>
          <input type="hidden" name="suite" value={suite} />
          <input type="hidden" name="intent" value="renvoi" />
          {invitation ? <input type="hidden" name="invitation" value={invitation} /> : null}
          <BoutonEnvoi className="btn discret sm" enCours="Envoi…">Renvoyer un e-mail</BoutonEnvoi>
        </form>
        <a className="btn discret sm" href={invitation ? suite : `/connexion${suite !== '/accueil' ? `?suite=${encodeURIComponent(suite)}` : ''}`}>Changer d&apos;adresse</a>
      </div>
      <p className="small faint">{invitation ? 'Rien reçu ? Regardez dans les indésirables, et vérifiez l\'adresse.' : <>Rien reçu ? Regardez dans les indésirables, et vérifiez que c&apos;est bien l&apos;adresse utilisée lors du paiement : elle figure sur votre reçu.</>}</p>
    </div>
  );
}
