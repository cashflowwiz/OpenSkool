// Les messages envoyés, un par ligne, avec leur état : tout l'historique des e-mails, ou les destinataires d'un envoi.
import Link from 'next/link';
import { dateHeure } from '@/lib/format';
import { nomComplet } from '@/lib/studio/contacts';
import { historique, type Envoi } from '@/lib/studio/messages/historique';

const PAR_PAGE = 50;
const SORTES: Record<string, string> = { broadcast: 'Broadcast', sequence: 'Sequence', automation: 'Automation', transactional: 'Service', reply: 'Reply' };

function etatDe(m: Envoi): [string, string, string | null] {
  if (m.retry_at) return ['Trying again', 'orange', `${m.error ?? ''} Next try ${dateHeure(m.retry_at)}.`.trim()];
  if (m.status === 'queued') return [m.hold_until ? 'Waiting' : 'Queued', '', m.hold_until ? `Until ${dateHeure(m.hold_until)}` : null];
  if (m.status === 'failed') return ['Failed', 'rouge', m.error];
  if (m.status === 'skipped') return ['Not sent', '', m.error];
  if (m.unsubscribed_at) return ['Unsubscribed', 'orange', null];
  if (m.clicked_at) return ['Clicked', 'violet', null];
  if (m.opened_at) return ['Opened', 'vert', null];
  return [m.status === 'delivered' ? 'Delivered' : 'Sent', m.status === 'delivered' ? 'vert' : '', null];
}

export default async function ListeEnvois({ base, canal, refId, sp, vide }: { base: string; canal: 'email' | 'sms'; refId?: string; sp: { etat?: string; q?: string; page?: string }; vide: React.ReactNode }) {
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? '1', 10) || 1));
  const { lignes, total } = await historique({ canal, refId, etat: sp.etat, texte: sp.q, limite: PAR_PAGE, decalage: (page - 1) * PAR_PAGE });
  if (!total && !sp.etat && !sp.q) return <>{vide}</>;
  const [chemin, fixes] = base.split('?');
  const adresse = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(fixes);
    for (const [k, v] of Object.entries({ etat: sp.etat, q: sp.q, ...o })) if (v) p.set(k, v);
    return `${chemin}?${p}`;
  };
  const filtres: [string, string][] = canal === 'email' ? [['', 'All'], ['opened', 'Opened'], ['clicked', 'Clicked'], ['waiting', 'Waiting'], ['failed', 'Not sent']] : [['', 'All'], ['sent', 'Sent'], ['waiting', 'Waiting'], ['failed', 'Not sent']];
  return (
    <>
      <form className="barre-filtres" action={chemin}>
        {[...new URLSearchParams(fixes)].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {sp.etat ? <input type="hidden" name="etat" value={sp.etat} /> : null}
        <input className="input" type="search" name="q" defaultValue={sp.q} placeholder={refId ? 'Search a person' : 'Search a person or a subject'} aria-label="Search" />
        <button className="btn" type="submit">Search</button>
        <div className="segments fin">{filtres.map(([v, l]) => <Link key={v} href={adresse({ etat: v || undefined })} aria-current={(sp.etat ?? '') === v ? 'page' : undefined}>{l}</Link>)}</div>
      </form>
      {!lignes.length ? <div className="carte vide"><b>Nothing matches</b><Link className="lien" href={base}>Clear the search</Link></div> : (
        <div className="carte tableau-boite">
          <table className="tableau">
            <thead><tr><th>Contact</th>{refId ? null : <><th className="tel-non">Subject</th><th className="tel-non">Type</th></>}<th>Status</th><th className="tel-non">Date</th></tr></thead>
            <tbody>{lignes.map((m) => {
              const [etat, couleur, detail] = etatDe(m);
              const qui = m.contact_id ? nomComplet(m) : 'Deleted contact';
              const coord = canal === 'sms' ? m.phone : m.email;
              return (
                <tr key={m.id}>
                  <td>{m.contact_id ? <Link className="titre-lien" href={`/studio/contacts/${m.contact_id}`}><b>{qui}</b>{coord && coord !== qui ? <small className={refId ? undefined : 'tel-non'}>{coord}</small> : null}{refId ? null : <small className="tel-oui">{m.subject}</small>}</Link> : <span className="muted">{qui}</span>}</td>
                  {refId ? null : <><td className="tel-non lien-clique">{m.subject || '—'}</td><td className="tel-non">{SORTES[m.kind] ?? m.kind}</td></>}
                  <td><span className={`badge ${couleur}`}>{etat}</span>{detail ? <div className="small faint">{detail}</div> : null}</td>
                  <td className="tel-non small muted" style={{ whiteSpace: 'nowrap' }}>{dateHeure(m.at)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      <div className="pagination">
        <span className="small muted">{total} {total === 1 ? 'message' : 'messages'}{total > PAR_PAGE ? `, page ${page} of ${Math.ceil(total / PAR_PAGE)}` : ''}</span>
        <div className="ligne">
          {page > 1 ? <Link className="btn sm" href={adresse({ page: String(page - 1) })}>Previous</Link> : null}
          {page * PAR_PAGE < total ? <Link className="btn sm" href={adresse({ page: String(page + 1) })}>Next</Link> : null}
        </div>
      </div>
    </>
  );
}
