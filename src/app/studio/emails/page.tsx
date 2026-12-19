import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import Onglets from '@/components/Onglets';
import Ajout from '@/components/Ajout';
import FormAdmin from '@/components/FormAdmin';
import ListeBroadcasts, { part } from '@/components/studio/messages/ListeBroadcasts';
import ListeEnvois from '@/components/studio/messages/ListeEnvois';
import SansAdresse from '@/components/studio/messages/SansAdresse';
import { listerSequences } from '@/lib/studio/messages/edition';
import { creerSequence } from './actions';
import '../contacts/contacts.css';
import '@/components/studio/messages/messages.css';

export const metadata = { title: 'Emails' };
export const maxDuration = 300;

export default async function Emails({ searchParams }: { searchParams: Promise<{ onglet?: string; etat?: string; q?: string; page?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = ['sequences', 'sent'].includes(sp.onglet ?? '') ? sp.onglet! : 'broadcasts';
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Emails</h1></div>
      <Onglets base="/studio/emails" actif={onglet} onglets={[{ id: 'broadcasts', label: 'Broadcasts' }, { id: 'sequences', label: 'Sequences' }, { id: 'sent', label: 'Sent' }]} />
      <SansAdresse />
      {onglet === 'broadcasts' ? <ListeBroadcasts canal="email" /> : onglet === 'sequences' ? <Sequences />
        : <ListeEnvois base="/studio/emails?onglet=sent" canal="email" sp={sp} vide={<div className="carte vide"><b>No emails sent yet</b><Link className="lien" href="/studio/emails">Write your first broadcast</Link></div>} />}
    </>
  );
}

async function Sequences() {
  const liste = await listerSequences();
  const ajout = <Ajout label="Add a sequence"><FormAdmin action={creerSequence} bouton="Create sequence" enCours="Creating…"><label className="champ"><span>Name</span><input className="input" name="name" maxLength={120} placeholder="Welcome" required autoFocus /></label></FormAdmin></Ajout>;
  return (
    <>
      <div style={{ marginBottom: 16 }}>{ajout}</div>
      {!liste.length ? <div className="carte vide"><b>No sequences yet</b>A sequence sends your messages one after the other, from the day someone joins.</div> : (
        <div className="carte tableau-boite">
          <table className="tableau">
            <thead><tr><th>Sequence</th><th className="nombre">In progress</th><th className="nombre tel-non">Finished</th><th className="nombre tel-non">Emails sent</th><th className="nombre">Opened</th><th className="nombre tel-non">Clicked</th></tr></thead>
            <tbody>{liste.map((s) => (
              <tr key={s.id}>
                <td className="lien-clique"><Link className="titre-lien" href={`/studio/emails/sequences/${s.id}`}><b>{s.name}</b><small>{s.etapes === 0 ? 'No steps' : `${s.etapes} ${s.etapes === 1 ? 'step' : 'steps'}${s.allumees < s.etapes ? `, ${s.allumees} on` : ''}`}</small></Link></td>
                <td className="nombre">{s.actifs}</td><td className="nombre tel-non">{s.finis}</td><td className="nombre tel-non">{s.envoyes}</td><td className="nombre">{part(s.ouverts, s.envoyes)}</td><td className="nombre tel-non">{part(s.clics, s.envoyes)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
