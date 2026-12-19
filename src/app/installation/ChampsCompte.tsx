'use client';
// L'adresse et le code d'installation, dans la première étape. La page de lancement d'openfunnel.org ouvre le site neuf
// avec les deux dans l'ancre de l'adresse (/installation#code=…&email=…) : une ancre reste dans le navigateur, elle ne part
// jamais au serveur. Ils sont posés dans leurs champs et l'ancre est effacée aussitôt. Le code reçu ainsi se présente comme
// un mot de passe : le navigateur propose de l'enregistrer, et le redonnera à la connexion tant que le site n'envoie pas
// d'e-mail (« garder »).
import { useEffect, useRef, useState } from 'react';

export default function ChampsCompte({ garder }: { garder: boolean }) {
  const email = useRef<HTMLInputElement>(null), code = useRef<HTMLInputElement>(null);
  const [recu, setRecu] = useState(false);
  useEffect(() => {
    const ancre = new URLSearchParams(location.hash.slice(1)), c = ancre.get('code'), e = ancre.get('email');
    if (!c) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (code.current) code.current.value = c;
    if (e && email.current && !email.current.value) email.current.value = e;
    setRecu(true);
  }, []);
  return (
    <>
      <label className="champ"><span>Email address</span><input ref={email} className="input" name="email" type="email" required autoComplete={recu ? 'username' : 'email'} /></label>
      <label className="champ">
        <span>Setup code</span>
        <input ref={code} className="input" name="code" type={recu ? 'password' : 'text'} required autoComplete={recu ? 'new-password' : 'off'} spellCheck={false} placeholder="XXXX-XXXX" style={{ textTransform: 'uppercase', letterSpacing: '.1em' }} />
        <small>{recu ? 'Filled in for you.' : 'Printed in the server log on first start, or the value of SETUP_TOKEN.'}{garder ? ' Keep it: it logs you in until your site can send emails.' : ''}</small>
      </label>
    </>
  );
}
