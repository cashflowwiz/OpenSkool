import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { contactParId, nomComplet, paiementsAVenir, tagsDuContact, tags } from '@/lib/studio/contacts';
import { journal } from '@/lib/studio/evenements';
import { decrireJournal, direSource } from '@/lib/studio/contacts-outils/journal';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import { sequencesAuChoix } from '@/lib/studio/messages/sequences';
import { montant } from '@/lib/studio/argent';
import { dateCourte, dateHeure, ilYa, initiales } from '@/lib/format';
import { Croix } from '@/components/icones';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import Ajout from '@/components/Ajout';
import Personne from '@/components/studio/Personne';
import { ajouterTagAction, changerAccord, mettreEnSequence, modifierContact, noter, retirerTagAction, supprimerContact } from '../actions';
import '../contacts.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Contact' };

const EMAIL: Record<string, string> = { active: 'Receives emails', unconfirmed: 'Email not confirmed', unsubscribed: 'Unsubscribed from emails', bounced: 'Email address bounced', complained: 'Marked an email as spam' };
const SMS: Record<string, string> = { none: 'Has not agreed to SMS', opted_in: 'Agreed to receive SMS', opted_out: 'Stopped SMS' };
const VENTE: Record<string, [string, string]> = { pending: ['Pending', ''], paid: ['Paid', 'vert'], partially_refunded: ['Partly refunded', 'orange'], refunded: ['Refunded', 'rouge'], failed: ['Failed', 'rouge'] };
const ENVOI: Record<string, string> = { queued: 'Waiting', sent: 'Sent', delivered: 'Delivered', failed: 'Failed', skipped: 'Not sent' };

export default async function FicheContact({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const c = await contactParId((await params).id);
  if (!c) notFound();
  const sp = await searchParams;
  const onglet = ['details', 'orders', 'messages'].includes(sp.onglet ?? '') ? sp.onglet! : 'activity';
  const [mesTags, tousTags, sequences, [chiffres], aVenir, affilie] = await Promise.all([
    tagsDuContact(c.id), tags(), sequencesAuChoix(),
    q<{ commandes: number; messages: number; commissions: boolean }>(`select (select count(*)::int from sales where contact_id = $1 and status <> 'pending') as commandes,
      exists (select 1 from commissions k join affiliates a on a.id = k.affiliate_id where a.contact_id = $1) as commissions,
      (select count(*)::int from messages_out where contact_id = $1) + (select count(*)::int from messages_in where contact_id = $1) as messages`, [c.id]),
    paiementsAVenir(c.id),
    c.affiliate_id ? q<{ id: string; nom: string | null; email: string | null }>(`select k.id, nullif(trim(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'')), '') as nom, k.email from affiliates a join contacts k on k.id = a.contact_id where a.id = $1`, [c.affiliate_id]) : [],
  ]);
  const nom = nomComplet(c);
  const provenance = c.first_touch;
  // Ce qui reste d'une personne effacée (effacerContact) se dit avant de l'effacer.
  const restes = [Number(chiffres.commandes) ? 'orders' : '', chiffres.commissions ? 'commissions' : ''].filter(Boolean).join(' and ');
  const effacer = restes || c.user_id ? `Delete this person?${restes ? ` Their ${restes} stay, without their name.` : ''}${c.user_id ? ' Their members area account stays as it is.' : ''}` : 'Delete this person and their history for good?';
  return (
    <>
      <Retour href="/studio/contacts">Contacts</Retour>
      <div className="fiche-tete">
        <span className="avatar lg" aria-hidden="true">{initiales([c.first_name, c.last_name].filter(Boolean).join(' ') || null, c.email ?? c.phone ?? '?')}</span>
        <div className="t">
          <h1 className="titre-page">{nom}</h1>
          <div className="fiche-coord">{[c.email !== nom ? c.email : null, c.phone !== nom ? c.phone : null].filter(Boolean).join(' · ') || `Added ${dateCourte(c.created_at)}`}</div>
        </div>
      </div>
      <div className="fiche">
        <div style={{ minWidth: 0 }}>
          <Onglets base={`/studio/contacts/${c.id}`} actif={onglet} onglets={[
            { id: 'activity', label: 'Activity' }, { id: 'details', label: 'Details' },
            { id: 'orders', label: 'Orders', compte: Number(chiffres.commandes) }, { id: 'messages', label: 'Messages', compte: Number(chiffres.messages) },
          ]} />
          {onglet === 'activity' ? <Activite id={c.id} /> : onglet === 'details' ? <Details c={c} /> : onglet === 'orders' ? <Commandes id={c.id} /> : <Messages id={c.id} />}
        </div>
        <aside className="fiche-cote">
          <section className="carte pad">
            <h2>Tags</h2>
            {mesTags.length ? (
              <div className="puces" style={{ marginBottom: 12 }}>
                {mesTags.map((t) => (
                  <form key={t.id} action={retirerTagAction} className="badge">
                    <input type="hidden" name="id" value={c.id} /><input type="hidden" name="tag" value={t.id} />
                    {t.name}<button className="tag-x" aria-label={`Remove ${t.name}`}><Croix size={12} /></button>
                  </form>
                ))}
              </div>
            ) : null}
            <Ajout label="Add a tag" carte={false}>
              <FormAdmin action={ajouterTagAction} bouton="Add tag"><input type="hidden" name="id" value={c.id} /><input className="input" name="tag" list="tags-fiche" maxLength={60} aria-label="Tag" required autoFocus />
                <datalist id="tags-fiche">{tousTags.map((t) => <option key={t.id} value={t.name} />)}</datalist></FormAdmin>
            </Ajout>
          </section>
          <section className="carte pad">
            <h2>Permissions</h2>
            {c.email ? <div className="accord"><span>{EMAIL[c.email_status]}</span>{['active', 'unconfirmed'].includes(c.email_status) ? <Accord id={c.id} vers="email_non" label="Unsubscribe" /> : null}</div> : null}
            {c.phone ? <div className="accord"><span>{SMS[c.sms_status]}</span>{c.sms_status === 'opted_in' ? <Accord id={c.id} vers="sms_non" label="Stop SMS" /> : null}</div> : null}
            {sequences.length ? (
              <div style={{ marginTop: 10 }}>
                <Ajout label="Add to a sequence" carte={false}>
                  <FormAdmin action={mettreEnSequence} bouton="Add"><input type="hidden" name="id" value={c.id} />
                    <select className="select" name="sequence" aria-label="Sequence" required defaultValue=""><option value="" disabled>Choose a sequence</option>{sequences.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormAdmin>
                </Ajout>
              </div>
            ) : null}
          </section>
          <section className="carte pad">
            <h2>Origin</h2>
            <dl className="origine small">
              <dt>Added</dt><dd>{dateCourte(c.created_at)}</dd>
              {c.source ? <><dt>From</dt><dd>{direSource(c.source)}</dd></> : null}
              {provenance?.utm_source ? <><dt>Source</dt><dd>{[provenance.utm_source, provenance.utm_medium, provenance.utm_campaign].filter(Boolean).join(' / ')}</dd></> : null}
              {provenance?.referrer ? <><dt>Referrer</dt><dd>{provenance.referrer}</dd></> : null}
              {affilie[0] ? <><dt>Affiliate</dt><dd><Personne classe="lien" id={affilie[0].id} nom={affilie[0].nom} email={affilie[0].email} /></dd></> : null}
            </dl>
          </section>
          <div><Confirmer action={supprimerContact} champs={{ id: c.id }} label="Delete contact" question={effacer} classe="btn discret sm"
            empeche={aVenir ? <>This person still has payments to come. <Link className="lien" href={`/studio/ventes/${aVenir}?onglet=subscriptions`}>End their subscription</Link> before you delete them.</> : null} /></div>
        </aside>
      </div>
    </>
  );
}

function Accord({ id, vers, label }: { id: string; vers: string; label: string }) {
  return <form action={changerAccord}><input type="hidden" name="id" value={id} /><input type="hidden" name="vers" value={vers} /><BoutonEnvoi className="btn discret sm">{label}</BoutonEnvoi></form>;
}

async function Activite({ id }: { id: string }) {
  const lignes = await decrireJournal(await journal(id, 200));
  return (
    <div className="carte">
      <div className="note-form"><FormAdmin action={noter} bouton="Add note"><input type="hidden" name="id" value={id} /><textarea className="textarea" name="text" placeholder="Write a note about this person" aria-label="Note" maxLength={2000} required /></FormAdmin></div>
      {lignes.length === 0 ? <div className="vide"><b>Nothing yet</b>Sign-ups, orders and messages show here.</div> : (
        <ul className="journal">{lignes.map((l) => <li key={l.id} className={l.note ? 'note' : undefined}><b>{l.titre}</b><time dateTime={new Date(l.at).toISOString()} title={dateHeure(l.at)}>{ilYa(l.at)}</time>{l.detail ? <p>{l.detail}</p> : null}</li>)}</ul>
      )}
    </div>
  );
}

async function Details({ c }: { c: NonNullable<Awaited<ReturnType<typeof contactParId>>> }) {
  const champs = await champsPersonnalises();
  return (
    <div className="carte pad">
      <FormAdmin action={modifierContact}>
        <input type="hidden" name="id" value={c.id} />
        <div className="grille-2">
          <label className="champ"><span>First name</span><input className="input" name="first_name" defaultValue={c.first_name ?? ''} maxLength={80} /></label>
          <label className="champ"><span>Last name</span><input className="input" name="last_name" defaultValue={c.last_name ?? ''} maxLength={80} /></label>
          <label className="champ"><span>Email</span><input className="input" name="email" type="email" defaultValue={c.email ?? ''} maxLength={254} /></label>
          <label className="champ"><span>Phone</span><input className="input" name="phone" type="tel" defaultValue={c.phone ?? ''} maxLength={40} /></label>
          {champs.map((ch) => {
            const v = c.fields?.[ch.key];
            const nom = `champ_${ch.key}`;
            if (ch.type === 'checkbox') return <label key={ch.key} className="case" style={{ alignSelf: 'end', paddingBottom: 10 }}><input type="checkbox" name={nom} defaultChecked={Boolean(v)} /><span>{ch.label}</span></label>;
            return (
              <label key={ch.key} className="champ"><span>{ch.label}</span>
                {ch.type === 'select'
                  ? <select className="select" name={nom} defaultValue={String(v ?? '')}><option value="">—</option>{ch.options.map((o) => <option key={o}>{o}</option>)}</select>
                  : <input className="input" name={nom} type={ch.type === 'date' ? 'date' : 'text'} inputMode={ch.type === 'number' ? 'decimal' : undefined} defaultValue={String(v ?? '')} maxLength={500} />}
              </label>
            );
          })}
        </div>
      </FormAdmin>
    </div>
  );
}

async function Commandes({ id }: { id: string }) {
  const ventes = await q<{ id: string; number: string; status: string; currency: string; created_at: string; titres: string | null; paye: string | null }>(
    `select s.id, s.number, s.status, s.currency, s.created_at,
       (select string_agg(i.title, ', ' order by array_position(array['main','bump','upsell','downsell'], i.role), i.created_at) from sale_items i where i.sale_id = s.id and (i.status in ('paid','refunded') or s.status = 'failed')) as titres,
       (select sum(c.amount_cents - c.refunded_cents) from charges c where c.sale_id = s.id and c.status in ('succeeded','partially_refunded','refunded')) as paye
     from sales s where s.contact_id = $1 and s.status <> 'pending' order by s.created_at desc`, [id]);
  if (ventes.length === 0) return <div className="carte vide"><b>No orders</b>What this person buys shows here.</div>;
  return (
    <div className="carte tableau-boite">
      <table className="tableau">
        <thead><tr><th>Order</th><th>Items</th><th>Status</th><th className="nombre">Paid</th><th className="nombre">Date</th></tr></thead>
        <tbody>{ventes.map((v) => (
          <tr key={v.id}><td><Link className="lien" href={`/studio/ventes/${v.id}`}>#{v.number}</Link></td><td>{v.titres}</td><td><span className={`badge ${VENTE[v.status]?.[1] ?? ''}`}>{VENTE[v.status]?.[0] ?? v.status}</span></td>
            <td className="nombre">{montant(Number(v.paye ?? 0), v.currency)}</td><td className="nombre small">{dateCourte(v.created_at)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

async function Messages({ id }: { id: string }) {
  const lignes = await q<{ id: string; sens: string; channel: string; titre: string | null; statut: string | null; opened_at: string | null; clicked_at: string | null; at: string }>(
    `select id::text, 'out' as sens, channel, coalesce(nullif(subject, ''), body) as titre, status as statut, opened_at, clicked_at, created_at as at from messages_out where contact_id = $1
     union all select id::text, 'in', channel, body, null, null, null, at from messages_in where contact_id = $1 order by at desc limit 200`, [id]);
  if (lignes.length === 0) return <div className="carte vide"><b>No messages</b>Emails and SMS sent to this person show here.</div>;
  return (
    <div className="carte"><ul className="journal">{lignes.map((l) => (
      <li key={l.id}><b>{l.titre}</b><time dateTime={new Date(l.at).toISOString()} title={dateHeure(l.at)}>{ilYa(l.at)}</time>
        <p>{[l.channel === 'sms' ? 'SMS' : 'Email', l.sens === 'in' ? 'Received' : l.clicked_at ? 'Clicked' : l.opened_at ? 'Opened' : ENVOI[l.statut ?? ''] ?? null].filter(Boolean).join(' · ')}</p></li>
    ))}</ul></div>
  );
}
