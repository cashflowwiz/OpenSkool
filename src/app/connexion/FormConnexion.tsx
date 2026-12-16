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
          <span>Email address</span>
          <input className="input" type="email" name="email" required autoComplete="email" autoFocus defaultValue={etat.email} placeholder="you@example.com" inputMode="email" />
          {invitation ? <small>You'll get a code to confirm your address.</small> : <small>The one you used for your purchase.</small>}
        </label>
        {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
        <BoutonEnvoi className="btn primaire lg plein" enCours="Sending…">{invitation ? 'Get my code' : 'Email me a login link'}</BoutonEnvoi>
      </form>
    );
  }

  return (
    <div className="form">
      <p className="message info">
        {invitation ? <>We just sent an email to <b>{etat.email}</b>.</> : <>If an account exists for <b>{etat.email}</b>, we just sent it an email.</>} Click its button, or enter its 6-digit code here.
      </p>
      <form action={agir} className="form">
        <input type="hidden" name="suite" value={suite} />
        <input type="hidden" name="intent" value="code" />
        {invitation ? <input type="hidden" name="invitation" value={invitation} /> : null}
        <label className="champ">
          <span>Code from the email</span>
          <input className="input code-input" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} autoFocus placeholder="000000" />
        </label>
        {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
        {etat.info ? <p className="message ok">{etat.info}</p> : null}
        <BoutonEnvoi className="btn primaire lg plein" enCours="Checking…">Log in</BoutonEnvoi>
      </form>
      <div className="ligne" style={{ justifyContent: 'space-between' }}>
        <form action={agir}>
          <input type="hidden" name="suite" value={suite} />
          <input type="hidden" name="intent" value="renvoi" />
          {invitation ? <input type="hidden" name="invitation" value={invitation} /> : null}
          <BoutonEnvoi className="btn discret sm" enCours="Sending…">Resend email</BoutonEnvoi>
        </form>
        <a className="btn discret sm" href={invitation ? suite : `/connexion${suite !== '/accueil' ? `?suite=${encodeURIComponent(suite)}` : ''}`}>Use another address</a>
      </div>
      <p className="small faint">{invitation ? 'Nothing yet? Check your spam folder, and make sure the address is right.' : <>Nothing yet? Check your spam folder, and make sure this is the address you used to pay: it&apos;s on your receipt.</>}</p>
    </div>
  );
}
