'use client';
// Le formulaire de carte de Whop, posé dans la page de paiement du site. Le numéro de carte reste chez Whop : il n'en
// sort qu'un jeton à usage unique, que le serveur encaisse. Une étape de la banque s'ouvre par-dessus la page.
import { useEffect, useState, useTransition } from 'react';
import { BrandingElement, PaymentElement, Payments, useWhop, usePayments, WhopElements } from '@whop/elements-react';
import { loadWhop } from '@whop/elements';
import { payerWhop } from '@/app/paiement/actions';

interface Props {
  session: string; compte: string; bacASable: boolean; devise: string; montant: number; email: string; nom: string; pays: string | null; codePostal: string | null;
  retour: string; retourAbsolu?: string; /** Un paiement déjà commencé attend la confirmation de la banque. */ secret: string | null; accord: string; bouton: string;
}
const PERDU = 'We couldn’t confirm the payment. Try again: you won’t be charged twice.';
const BANQUE = 'Your bank didn’t confirm this payment. Try again, or use another card.';
const codeDe = (e: unknown) => (typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '');

export default function PayerWhop(p: Props) {
  const [sombre, setSombre] = useState<boolean | null>(null);
  useEffect(() => {
    const choix = document.documentElement.dataset.theme;
    setSombre(choix ? choix === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);
  if (sombre === null) return <p className="ve-accord" role="status">Loading…</p>;
  return (
    <WhopElements elements={loadWhop()} environment={p.bacASable ? 'sandbox' : 'production'} appearance={{ theme: { appearance: sombre ? 'dark' : 'light', accentColor: 'gray', grayColor: 'gray' } }} locale="en">
      <Paiement {...p} />
    </WhopElements>
  );
}

function Paiement(p: Props) {
  const whop = useWhop();
  const [secret, setSecret] = useState(p.secret);
  const [erreur, setErreur] = useState('');
  const [attend, demarrer] = useTransition();
  const [part, setPart] = useState(false);
  const partir = (url: string) => { setPart(true); window.location.assign(url); };

  async function banque(cle: string) {
    if (!whop) return;
    setSecret(cle);
    try {
      const r = await whop.payments.handleNextAction({ clientSecret: cle, returnUrl: p.retourAbsolu });
      if (r.redirected) { setPart(true); return; }
      if (r.status === 'succeeded' || r.status === 'processing' || r.status === 'confirming') { partir(p.retour); return; }
      if (r.status !== 'requires_action') setSecret(null);
      setErreur(BANQUE);
    } catch { setErreur(BANQUE); }
  }
  async function encaisser(jeton: string) {
    const r = await payerWhop(p.session, jeton).catch(() => ({ erreur: PERDU }));
    if ('url' in r) partir(r.url);
    else if ('secret' in r) await banque(r.secret);
    else setErreur(r.erreur);
  }
  const occupe = attend || part;
  const commun = { accountId: p.compte, currency: p.devise, returnUrl: p.retourAbsolu, setupFutureUsage: 'off_session' as const, paymentMethodConfiguration: { enabled: ['card', 'apple_pay', 'google_pay'], include_platform_defaults: false } };
  const formulaire = <Formulaire {...p} erreur={erreur} occupe={occupe} effacer={() => setErreur('')} lancer={(prendre) => demarrer(async () => {
    setErreur('');
    let jeton: string;
    try { jeton = await prendre(); } catch (e) {
      // Fermer la fenêtre d'Apple Pay ou de Google Pay n'est pas une erreur.
      if (codeDe(e) !== 'payment_request_cancelled') setErreur('Check your card details and try again.');
      return;
    }
    await encaisser(jeton);
  })} />;

  if (secret) {
    return (
      <div className="ve-partie">
        <p>Your bank asks you to confirm this payment.</p>
        {erreur ? <p className="ve-erreur" role="alert">{erreur}</p> : null}
        <button type="button" className="ve-btn plein" disabled={occupe || !whop} onClick={() => { setErreur(''); demarrer(() => banque(secret)); }}>{occupe ? 'One moment…' : 'Confirm with my bank'}</button>
        <button type="button" className="ve-lien" disabled={occupe} onClick={() => { setErreur(''); setSecret(null); }}>Use another card</button>
      </div>
    );
  }
  return p.montant > 0
    ? <Payments {...commun} amount={p.montant}>{formulaire}</Payments>
    : <Payments {...commun} mode="setup">{formulaire}</Payments>;
}

function Formulaire(p: Props & { erreur: string; occupe: boolean; effacer: () => void; lancer: (prendre: () => Promise<string>) => void }) {
  const payments = usePayments();
  const [pret, setPret] = useState(false);
  return (
    <form className="ve-partie" method="post" onSubmit={(e) => {
      e.preventDefault();
      if (!payments || p.occupe || !pret) return;
      p.lancer(async () => (await payments.createConfirmationToken({ billingDetails: { email: p.email } })).confirmationToken);
    }}>
      <PaymentElement
        fields={{ billingDetails: 'minimal', address: 'minimal', phone: 'never' }}
        defaultValues={{ billingDetails: { name: p.nom || undefined, address: p.pays ? { country: p.pays, postal_code: p.codePostal ?? undefined } : undefined } }}
        onChange={(e) => { setPret(e.complete); p.effacer(); }}
      />
      {p.erreur ? <p className="ve-erreur" role="alert">{p.erreur}</p> : null}
      {p.accord ? <p className="ve-accord">{p.accord}</p> : null}
      <button type="submit" className="ve-btn plein" disabled={p.occupe || !pret}>{p.occupe ? 'One moment…' : p.bouton}</button>
      <BrandingElement />
    </form>
  );
}
