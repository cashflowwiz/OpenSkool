import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { lireExpediteur } from '@/lib/studio/expediteur';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import Ajout from '@/components/Ajout';
import Confirmer from '@/components/Confirmer';
import ChampType from '@/components/studio/contacts/ChampType';
import ReglagesOutils from '@/components/ReglagesOutils';
import { creerChamp, enregistrerExpediteur, modifierChamp, supprimerChamp } from './actions';
import '../contacts/contacts.css';

export const metadata = { title: 'Settings' };
const TYPES: Record<string, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'List of choices', checkbox: 'Checkbox' };
const BRANCHEMENTS: [string, string, string][] = [
  ['Payments', 'Connect Stripe or Whop, or try orders with test cards.', '/studio/ventes?onglet=payments'],
  ['SMS', 'Connect Twilio and set the sending hours.', '/studio/sms?onglet=settings'],
  ['Webhooks', 'Tell your other tools when something happens.', '/studio/automatisations?onglet=webhooks'],
  ['systeme.io', 'Bring over your contacts, courses, products and funnels.', '/studio/reprise'],
  ['Brand', 'Name, logo and colour of your site.', '/admin?onglet=reglages&r=marque'],
  ['Tracking pixels', 'Google, Meta and TikTok.', '/admin?onglet=integrations&r=pixels'],
];

export default async function Reglages({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = ['fields', 'connections', 'tools'].includes(sp.onglet ?? '') ? sp.onglet! : 'sender';
  const [e, champs] = await Promise.all([lireExpediteur(), champsPersonnalises()]);
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Settings</h1></div>
      <Onglets base="/studio/reglages" actif={onglet} onglets={[{ id: 'sender', label: 'Sender' }, { id: 'fields', label: 'Custom fields', compte: champs.length }, { id: 'connections', label: 'Connections' }, { id: 'tools', label: 'Tools' }]} />
      {onglet === 'sender' ? (
        <div className="carte pad" style={{ maxWidth: 620 }}>
          <FormAdmin action={enregistrerExpediteur}>
            <label className="champ"><span>Sender name</span><input className="input" name="nom" defaultValue={e.nom} maxLength={80} /></label>
            <div className="grille-2">
              <label className="champ"><span>Sender address</span><input className="input" name="email" type="email" defaultValue={e.email} maxLength={254} /><small>On a domain verified with your email service.</small></label>
              <label className="champ"><span>Replies go to <em>(optional)</em></span><input className="input" name="repondre_a" type="email" defaultValue={e.repondre_a} maxLength={254} /></label>
            </div>
            <label className="champ"><span>Postal address</span><textarea className="textarea" name="adresse_postale" defaultValue={e.adresse_postale} maxLength={300} /><small>Shown at the bottom of your marketing emails, as the law requires.</small></label>
          </FormAdmin>
        </div>
      ) : onglet === 'fields' ? (
        <>
          <div style={{ marginBottom: 16 }}>
            <Ajout label="Add a field"><FormAdmin action={creerChamp} bouton="Add field"><label className="champ"><span>Name</span><input className="input" name="label" maxLength={60} required autoFocus /></label><ChampType /></FormAdmin></Ajout>
          </div>
          {champs.length === 0 ? <div className="carte vide"><b>No custom fields</b>Add one to keep what your forms ask: a company, a birthday, a goal.</div> : (
            <div className="carte">{champs.map((c) => (
              <div key={c.key} className="tag-ligne">
                <div className="t">{c.label} <span className="small muted" style={{ fontWeight: 400 }}>{TYPES[c.type]}</span></div>
                <code className="small faint">{`{{${c.key}}}`}</code>
                <Ajout geste label="Edit" titre={`Edit “${c.label}”`} carte={false}><FormAdmin action={modifierChamp}><input type="hidden" name="key" value={c.key} /><label className="champ"><span>Name</span><input className="input" name="label" defaultValue={c.label} maxLength={60} required /></label>
                  {c.type === 'select' ? <label className="champ"><span>Choices</span><textarea className="textarea" name="options" defaultValue={c.options.join('\n')} required /></label> : null}</FormAdmin></Ajout>
                <Confirmer action={supprimerChamp} champs={{ key: c.key }} question="Delete this field and its answers?" classe="btn discret sm" />
              </div>
            ))}</div>
          )}
        </>
      ) : onglet === 'tools' ? <ReglagesOutils /> : (
        <div className="admin-liste">{BRANCHEMENTS.map(([t, d, h]) => <div key={h} className="carte admin-item"><div className="t"><b>{t}</b><small>{d}</small></div><Link className="btn sm" href={h}>Open</Link></div>)}</div>
      )}
    </>
  );
}
