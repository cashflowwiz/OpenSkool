import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { dateCourte, dateHeure } from '@/lib/format';
import { nomComplet } from '@/lib/studio/contacts';
import { aRelancer, inscrits } from '@/lib/studio/messages/edition';
import { direRegle } from '@/lib/studio/messages/etapes';
import { etapesDe, lireSequence, type EtapeSequence, type Sequence } from '@/lib/studio/messages/sequences';
import { chiffres, ZERO } from '@/lib/studio/messages/suivi';
import Ajout from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import { Plus } from '@/components/icones';
import ArretAchat from '@/components/studio/messages/ArretAchat';
import Interrupteur from '@/components/studio/messages/Interrupteur';
import { part } from '@/components/studio/messages/ListeBroadcasts';
import SansAdresse from '@/components/studio/messages/SansAdresse';
import { ajouterEtape, ajouterInscrit, deplacerEtape, reglerSequence, relancerSequence, retirerInscrit, supprimerSequence } from '../../actions';
import '../../../contacts/contacts.css';
import '@/components/studio/messages/messages.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Sequence' };
export const maxDuration = 300;
const PAR_PAGE = 50;

export default async function PageSequence({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string; page?: string }> }) {
  await exigerAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const s = await lireSequence(id);
  if (!s) notFound();
  const onglet = ['contacts', 'settings'].includes(sp.onglet ?? '') ? sp.onglet! : 'steps';
  return (
    <div className="page-msg">
      <Retour href="/studio/emails?onglet=sequences">Sequences</Retour>
      <div className="tete-msg"><h1 className="titre-page">{s.name}</h1></div>
      <Onglets base={`/studio/emails/sequences/${s.id}`} actif={onglet} onglets={[{ id: 'steps', label: 'Steps' }, { id: 'contacts', label: 'Contacts' }, { id: 'settings', label: 'Settings' }]} />
      {onglet === 'steps' ? <Etapes s={s} /> : onglet === 'contacts' ? <Inscrits s={s} page={Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? '1', 10) || 1))} /> : <Reglages s={s} />}
    </div>
  );
}

const titre = (e: EtapeSequence) => (e.channel === 'sms' ? e.body_md.replace(/\s+/g, ' ').trim().slice(0, 90) : e.subject) || 'Untitled';

async function Etapes({ s }: { s: Sequence }) {
  const etapes = await etapesDe(s.id);
  const [stats, relance] = await Promise.all([chiffres(etapes.map((e) => e.id)), aRelancer(s.id)]);
  const ajouter = (
    <form action={ajouterEtape} className="ligne" style={{ marginTop: 16 }}>
      <input type="hidden" name="id" value={s.id} />
      <BoutonEnvoi className="btn" name="canal" value="email"><Plus size={16} />Add an email</BoutonEnvoi>
      <BoutonEnvoi className="btn" name="canal" value="sms"><Plus size={16} />Add a text</BoutonEnvoi>
    </form>
  );
  if (!etapes.length) return <div className="carte vide"><b>No steps yet</b>Start with the email people get when they join.<div style={{ display: 'grid', placeItems: 'center' }}>{ajouter}</div></div>;
  return (
    <>
      {etapes.some((e) => e.channel === 'email') ? <SansAdresse /> : null}
      {relance > 0 ? (
        <div className="message info pas-pret">
          <span>{relance} {relance === 1 ? 'contact has' : 'contacts have'} finished and {relance === 1 ? 'has' : 'have'} not received the steps added since.</span>
          <Confirmer action={relancerSequence} champs={{ id: s.id }} label="Send them the new steps" oui="Send" enCours="Starting…" classe="btn sm"
            question={`Send the new steps to ${relance} ${relance === 1 ? 'contact' : 'contacts'}?`} />
        </div>
      ) : null}
      <ol className="seq-etapes">
        {etapes.map((e, i) => {
          const c = stats.get(e.id) ?? ZERO;
          return (
            <li key={e.id} className={`carte etape${e.active ? '' : ' eteinte'}`}>
              <span className="etape-n">{i + 1}</span>
              <Link className="etape-t titre-lien" href={`/studio/emails/sequences/${s.id}/${e.id}`}><b>{titre(e)}</b><small>{direRegle(e, i === 0)}</small></Link>
              <div className="etape-g">
                <form action={deplacerEtape} className="fleches">
                  <input type="hidden" name="id" value={e.id} />
                  <button name="sens" value="monter" disabled={i === 0} aria-label={`Move step ${i + 1} up`}>↑</button>
                  <button name="sens" value="descendre" disabled={i === etapes.length - 1} aria-label={`Move step ${i + 1} down`}>↓</button>
                </form>
                <Interrupteur id={e.id} active={e.active} />
              </div>
              <div className="etape-c tnum">
                <span className={`badge ${e.active ? 'vert' : ''}`}>{e.active ? 'On' : 'Off'}</span>
                <span className="badge">{e.channel === 'sms' ? 'Text' : 'Email'}</span>
                <span>{c.envoyes} sent</span>
                {!c.envoyes ? null : e.channel === 'sms' ? <span>{part(c.remis, c.envoyes)} delivered</span> : <><span>{part(c.ouverts, c.envoyes)} opened</span><span>{part(c.clics, c.envoyes)} clicked</span><span>{part(c.desinscrits, c.envoyes)} unsubscribed</span></>}
              </div>
            </li>
          );
        })}
      </ol>
      {ajouter}
    </>
  );
}

const ETATS: Record<string, [string, string]> = { active: ['In progress', 'violet'], completed: ['Finished', 'vert'], stopped: ['Stopped', ''] };

async function Inscrits({ s, page }: { s: Sequence; page: number }) {
  const { lignes, total } = await inscrits(s.id, PAR_PAGE, (page - 1) * PAR_PAGE);
  const base = `/studio/emails/sequences/${s.id}?onglet=contacts`;
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <Ajout label="Add a contact"><FormAdmin action={ajouterInscrit} bouton="Add to sequence" enCours="Adding…"><input type="hidden" name="id" value={s.id} /><label className="champ"><span>Their email</span><input className="input" name="email" type="email" maxLength={254} required autoFocus /></label></FormAdmin></Ajout>
      </div>
      {!lignes.length ? <div className="carte vide"><b>No one here yet</b>Contacts join from a form, an offer, an automation, or by hand.</div> : (
        <>
          <div className="carte tableau-boite">
            <table className="tableau">
              <thead><tr><th>Contact</th><th>Status</th><th className="tel-non">Next message</th><th className="tel-non">Joined</th><th /></tr></thead>
              <tbody>{lignes.map((x) => {
                const nom = nomComplet(x), [etat, couleur] = ETATS[x.status] ?? [x.status, ''];
                return (
                  <tr key={x.contact_id}>
                    <td><Link className="titre-lien" href={`/studio/contacts/${x.contact_id}`}><b>{nom}</b>{x.email && x.email !== nom ? <small>{x.email}</small> : null}</Link></td>
                    <td><span className={`badge ${couleur}`}>{etat}</span></td>
                    <td className="tel-non small">{x.status !== 'active' ? '—' : x.next_at ? <>{x.etape}<div className="faint">{dateHeure(x.next_at)}</div></> : x.email_status === 'unconfirmed' ? 'Waits for their confirmation' : '—'}</td>
                    <td className="tel-non small muted" style={{ whiteSpace: 'nowrap' }}>{dateCourte(x.enrolled_at)}</td>
                    <td className="gestes">{x.status === 'active' ? <form action={retirerInscrit}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="contact" value={x.contact_id} /><BoutonEnvoi className="btn discret sm">Remove</BoutonEnvoi></form> : null}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="pagination">
            <span className="small muted">{total} {total === 1 ? 'contact' : 'contacts'}{total > PAR_PAGE ? `, page ${page} of ${Math.ceil(total / PAR_PAGE)}` : ''}</span>
            <div className="ligne">{page > 1 ? <Link className="btn sm" href={`${base}&page=${page - 1}`}>Previous</Link> : null}{page * PAR_PAGE < total ? <Link className="btn sm" href={`${base}&page=${page + 1}`}>Next</Link> : null}</div>
          </div>
        </>
      )}
    </>
  );
}

async function Reglages({ s }: { s: Sequence }) {
  // Une offre archivée déjà choisie reste visible : la décocher doit rester un choix.
  const offres = await q<{ id: string; name: string }>(`select id, name from offers where archived_at is null or id = any($1::uuid[]) order by lower(name)`, [s.stop_offers]);
  return (
    <div className="volets">
      <div className="carte pad">
        <FormAdmin action={reglerSequence}>
          <input type="hidden" name="id" value={s.id} />
          <label className="champ"><span>Name</span><input className="input" name="name" defaultValue={s.name} maxLength={120} required /></label>
          <ArretAchat offres={offres} choix={!s.stop_on_purchase ? 'non' : s.stop_offers.length ? 'offres' : 'tout'} choisies={s.stop_offers} />
        </FormAdmin>
      </div>
      <div><Confirmer action={supprimerSequence} champs={{ id: s.id }} label="Delete this sequence" question="Nothing more will be sent from it. Delete?" classe="btn discret sm" /></div>
    </div>
  );
}
