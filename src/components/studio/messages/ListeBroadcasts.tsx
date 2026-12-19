// Les envois à une liste, du plus récent au plus ancien, avec leurs chiffres.
import Link from 'next/link';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { nouveauBroadcast } from '@/app/studio/emails/actions';
import { dateHeure, pourcent } from '@/lib/format';
import { listerBroadcasts, type Broadcast, type Canal } from '@/lib/studio/messages/broadcasts';
import { chiffres, ZERO } from '@/lib/studio/messages/suivi';

export const STATUTS: Record<Broadcast['status'], [string, string]> = { draft: ['Draft', ''], scheduled: ['Scheduled', 'orange'], sending: ['Sending', 'violet'], sent: ['Sent', 'vert'] };
export const titreDe = (b: Broadcast): string => (b.channel === 'sms' ? b.body_md.replace(/\s+/g, ' ').trim().slice(0, 80) : b.subject.trim()) || 'Untitled';
export const part = (n: number, sur: number): string => (sur ? pourcent(n / sur) : '—');

export default async function ListeBroadcasts({ canal }: { canal: Canal }) {
  const liste = await listerBroadcasts(canal);
  const stats = await chiffres(liste.map((b) => b.id));
  const base = canal === 'sms' ? '/studio/sms/broadcasts' : '/studio/emails/broadcasts';
  const nouveau = <form action={nouveauBroadcast}><input type="hidden" name="canal" value={canal} /><BoutonEnvoi enCours="Creating…">New broadcast</BoutonEnvoi></form>;
  if (!liste.length) return <div className="carte vide"><b>No broadcasts yet</b><p style={{ marginBottom: 16 }}>{canal === 'sms' ? 'Write one text and send it to everyone who agreed to receive them, or to some tags.' : 'Write one email and send it to everyone, or to some tags.'}</p><div style={{ display: 'grid', placeItems: 'center' }}>{nouveau}</div></div>;
  return (
    <>
      <div style={{ marginBottom: 16 }}>{nouveau}</div>
      <div className="carte tableau-boite">
        <table className="tableau">
          <thead><tr><th>{canal === 'sms' ? 'Message' : 'Subject'}</th><th className="nombre">Sent</th>{canal === 'sms' ? <><th className="nombre">Delivered</th><th className="nombre tel-non">Segments</th></> : <><th className="nombre">Opened</th><th className="nombre">Clicked</th><th className="nombre tel-non">Unsubscribed</th></>}</tr></thead>
          <tbody>{liste.map((b) => {
            const c = stats.get(b.id) ?? ZERO, [etat, couleur] = STATUTS[b.status], parti = b.status === 'sending' || b.status === 'sent';
            const date = b.status === 'sent' ? b.sent_at : b.status === 'scheduled' ? b.scheduled_at : b.status === 'sending' ? b.started_at : b.created_at;
            return (
              <tr key={b.id}>
                <td className="lien-clique"><Link className="titre-lien" href={`${base}/${b.id}`}><b>{titreDe(b)}</b></Link><div className="ligne" style={{ gap: 8, marginTop: 4 }}><span className={`badge ${couleur}`}>{etat}</span><span className="small faint">{dateHeure(date)}</span></div></td>
                <td className="nombre">{parti ? c.envoyes.toLocaleString('en-US') : '—'}</td>
                {canal === 'sms' ? <><td className="nombre">{parti ? part(c.remis, c.envoyes) : '—'}</td><td className="nombre tel-non">{parti ? c.segments.toLocaleString('en-US') : '—'}</td></>
                  : <><td className="nombre">{parti ? part(c.ouverts, c.envoyes) : '—'}</td><td className="nombre">{parti ? part(c.clics, c.envoyes) : '—'}</td><td className="nombre tel-non">{parti ? part(c.desinscrits, c.envoyes) : '—'}</td></>}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}
