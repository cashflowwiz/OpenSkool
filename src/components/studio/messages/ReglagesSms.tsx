// Les réglages des SMS : le compte Twilio, l'expéditeur, les réponses et les heures permises.
import Link from 'next/link';
import { reglagePose } from '@/lib/reglages';
import { direJours } from '@/lib/studio/messages/etapes';
import { PAYS_FERIES, type RegleHeures } from '@/lib/studio/sms/heures';
import { nomPays, PAYS } from '@/lib/studio/sms/pays';
import { lireExpediteurSms, lireHeures, recoitReponses } from '@/lib/studio/sms/reglages';
import { adresseEntrante, adresseStatut } from '@/lib/studio/sms/twilio';
import { deconnecter, enregistrerCles, enregistrerExpediteur, supprimerHeures, verifier } from '@/app/studio/sms/actions';
import Ajout from '@/components/Ajout';
import Confirmer from '@/components/Confirmer';
import Copier from '@/components/Copier';
import FormAdmin from '@/components/FormAdmin';
import ChoixExpediteur from './ChoixExpediteur';
import FormHeures from './FormHeures';

const VOLETS: [string, string][] = [['account', 'Twilio account'], ['sender', 'Sender'], ['replies', 'Replies'], ['hours', 'Sending hours']];
const dire = (r: RegleHeures) => `${direJours(r.jours) || 'Every day'}, ${r.debut} to ${r.fin}${r.feries ? ', never on public holidays' : ''}`;

export default async function ReglagesSms({ volet }: { volet?: string }) {
  const actif = VOLETS.some(([v]) => v === volet) ? volet! : 'account';
  return (
    <div style={{ maxWidth: 680 }}>
      <nav className="segments sous-onglets" aria-label="SMS settings">{VOLETS.map(([v, l]) => <Link key={v} href={`/studio/sms?onglet=settings&r=${v}`} aria-current={v === actif ? 'page' : undefined} scroll={false}>{l}</Link>)}</nav>
      {actif === 'account' ? <Compte /> : actif === 'sender' ? <div className="carte pad"><FormAdmin action={enregistrerExpediteur}><ChoixExpediteur e={await lireExpediteurSms()} /></FormAdmin></div>
        : actif === 'replies' ? <Reponses /> : <HeuresPermises />}
    </div>
  );
}

async function Compte() {
  const [sid, token] = await Promise.all([reglagePose('TWILIO_ACCOUNT_SID'), reglagePose('TWILIO_AUTH_TOKEN')]);
  const pose = sid && token;
  // Des clés posées sur le serveur ne se changent pas d'ici.
  const serveur = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  return (
    <div className="volets">
      {serveur ? null : (
        <div className="carte pad">
          <FormAdmin action={enregistrerCles} bouton={pose ? 'Replace the keys' : 'Connect'} enCours="Checking…">
            <label className="champ"><span>Account SID</span><input className="input" name="sid" placeholder={sid ? 'Saved' : 'AC…'} autoComplete="off" spellCheck={false} maxLength={40} /></label>
            <label className="champ"><span>Auth Token</span><input className="input" name="token" type="password" placeholder={token ? 'Saved' : ''} autoComplete="new-password" maxLength={40} /><small>Both are on the home page of your Twilio console.</small></label>
          </FormAdmin>
        </div>
      )}
      {pose ? (
        <div className="carte pad">
          <FormAdmin action={verifier} bouton="Check the connection" enCours="Checking…" autres={serveur ? null : <Confirmer action={deconnecter} champs={{}} label="Disconnect" question="Stop sending texts with this account?" classe="btn discret" />}><p>Your Twilio keys are saved.</p></FormAdmin>
        </div>
      ) : null}
    </div>
  );
}

async function Reponses() {
  const e = await lireExpediteurSms();
  return (
    <div className="carte pad form">
      <div className="champ"><span>When a message comes in</span><Copier valeur={adresseEntrante()} /><small>{e.mode === 'service' ? 'In Twilio, open your Messaging Service, then Integration, “Send a webhook”, and paste it in Request URL.' : 'In Twilio, open your phone number, then Messaging, and paste it in “A message comes in” with HTTP POST.'}</small></div>
      {e.mode === 'service' ? <div className="champ"><span>Delivery status</span><Copier valeur={adresseStatut()} /><small>On the same page, in “Delivery Status Callback”.</small></div> : null}
      {recoitReponses(e) ? null : <p className="message info">Your current sender can&apos;t receive replies. <Link className="lien" href="/studio/sms?onglet=settings&r=sender">Change the sender</Link></p>}
    </div>
  );
}

async function HeuresPermises() {
  const h = await lireHeures();
  const pays = Object.keys(h.pays).map((p) => [p, nomPays(p)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]));
  const autres = PAYS.filter((p) => !h.pays[p]).map((p) => [p, nomPays(p)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <>
      <p className="muted" style={{ marginBottom: 14 }}>Marketing texts only leave within these hours, at the recipient&apos;s local time. The others wait for the next opening.</p>
      <div className="carte">
        <div className="heures-ligne"><div className="t"><b>All countries</b><small>{dire(h.generale)}</small></div><Ajout geste label="Edit" titre="All countries" carte={false}><FormHeures regle={h.generale} /></Ajout></div>
        {pays.map(([p, nom]) => (
          <div key={p} className="heures-ligne">
            <div className="t"><b>{nom}</b><small>{dire(h.pays[p])}</small></div>
            <Ajout geste label="Edit" titre={nom} carte={false}><FormHeures pays={p} regle={h.pays[p]} feries={PAYS_FERIES.includes(p)} /></Ajout>
            <Confirmer action={supprimerHeures} champs={{ pays: p }} label="Remove" question="Use the hours of all countries?" classe="btn discret sm" />
          </div>
        ))}
      </div>
      <div style={{ marginTop: 16 }}><Ajout label="Add a country"><FormHeures regle={h.generale} aChoisir={autres} /></Ajout></div>
    </>
  );
}
