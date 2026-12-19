// Un envoi à une liste, e-mail ou SMS : on l'écrit, on choisit à qui, on l'envoie ; puis on lit ses résultats.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { dateHeure } from '@/lib/format';
import { contactParEmail, tags } from '@/lib/studio/contacts';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import { compter, lireBroadcast, manques, type Broadcast, type Canal } from '@/lib/studio/messages/broadcasts';
import { contexteEmail, SANS_ADRESSE } from '@/lib/studio/messages/envoi';
import { ecrireDateLocale, enLocal, plusJours, versUtc } from '@/lib/studio/messages/fuseaux';
import { chiffres, clicsParLien, ZERO } from '@/lib/studio/messages/suivi';
import { expediteurRegle, lireExpediteurSms, mentionDuSite } from '@/lib/studio/sms/reglages';
import { annulerProgramme, apercuEmail, arreterEnvoi, dupliquerBroadcast, enregistrerTexte, essaiBroadcast, supprimerBroadcast } from '@/app/studio/emails/actions';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import { Relecture } from '@/components/Discussion';
import FormTravail from './FormTravail';
import Redaction from './Redaction';
import RedactionSms from './RedactionSms';
import Destinataires from './Destinataires';
import Depart from './Depart';
import Cadre from './Cadre';
import ListeEnvois from './ListeEnvois';
import { part, STATUTS, titreDe } from './ListeBroadcasts';
import '@/app/studio/contacts/contacts.css';
import './messages.css';
import Retour from '@/components/Retour';

export type Recherche = { onglet?: string; etat?: string; q?: string; page?: string };

export default async function PageBroadcast({ canal, id, sp }: { canal: Canal; id: string; sp: Recherche }) {
  const u = await exigerAdmin();
  const b = await lireBroadcast(id, canal);
  if (!b) notFound();
  const liste = canal === 'sms' ? '/studio/sms?onglet=broadcasts' : '/studio/emails';
  const base = `/studio/${canal === 'sms' ? 'sms' : 'emails'}/broadcasts/${b.id}`;
  const [etat, couleur] = STATUTS[b.status];
  const brouillon = b.status === 'draft', parti = b.status === 'sending' || b.status === 'sent';
  const onglets = brouillon ? [{ id: 'content', label: 'Content' }, { id: 'recipients', label: 'Recipients' }, { id: 'send', label: 'Send' }]
    : parti ? [{ id: 'results', label: 'Results' }, { id: 'people', label: 'People' }, { id: 'message', label: 'Message' }] : [{ id: 'schedule', label: 'Schedule' }, { id: 'message', label: 'Message' }];
  const onglet = onglets.find((o) => o.id === sp.onglet)?.id ?? onglets[0].id;
  return (
    <div className="page-msg">
      {b.status === 'sending' || (b.status === 'scheduled' && new Date(b.scheduled_at!).getTime() < Date.now() + 120e3) ? <Relecture secondes={4} /> : null}
      <Retour href={liste}>Broadcasts</Retour>
      <div className="tete-msg">
        <h1 className="titre-page">{titreDe(b)}</h1>
        <span className={`badge ${couleur}`}>{etat}</span>
        {brouillon ? <Confirmer action={supprimerBroadcast} champs={{ id: b.id }} question="Delete this draft?" classe="btn discret sm" />
          : <form action={dupliquerBroadcast}><input type="hidden" name="id" value={b.id} /><BoutonEnvoi className="btn sm" enCours="Copying…">Duplicate</BoutonEnvoi></form>}
      </div>
      {brouillon && b.error ? <p className="message erreur" style={{ marginBottom: 18 }}>{b.error}</p> : null}
      <Onglets base={base} actif={onglet} onglets={onglets} />
      {onglet === 'content' ? <Contenu b={b} base={base} />
        : onglet === 'recipients' ? <Choix b={b} base={base} />
        : onglet === 'send' ? <Envoi b={b} u={u} base={base} />
        : onglet === 'schedule' ? <Programme b={b} />
        : onglet === 'results' ? <Resultats b={b} />
        : onglet === 'people' ? <ListeEnvois base={`${base}?onglet=people`} canal={canal} refId={b.id} sp={sp} vide={<div className="carte vide"><b>No one received it</b>No contact matched the recipients when it was sent.</div>} />
        : <Message b={b} />}
    </div>
  );
}

async function Contenu({ b, base }: { b: Broadcast; base: string }) {
  const champs = (await champsPersonnalises()).map((c) => ({ key: c.key, label: c.label }));
  return (
    <div className="carte pad">
      <FormTravail action={enregistrerTexte} auto pied={<Link className="btn primaire" href={`${base}?onglet=recipients`}>Choose recipients</Link>}>
        <input type="hidden" name="id" value={b.id} />
        {b.channel === 'sms' ? <RedactionSms body={b.body_md} champs={champs} mention={await mentionDuSite()} /> : <Redaction subject={b.subject} preview={b.preview} body={b.body_md} champs={champs} />}
      </FormTravail>
    </div>
  );
}

async function Choix({ b, base }: { b: Broadcast; base: string }) {
  const [listeTags, nombre] = await Promise.all([tags(), compter(b.channel, b.include_tags, b.exclude_tags)]);
  return (
    <div className="carte pad">
      <Destinataires id={b.id} canal={b.channel} tags={listeTags.map((t) => ({ id: t.id, name: t.name }))} inclure={b.include_tags} exclure={b.exclude_tags} nombre={nombre} />
      <div className="pied-form" style={{ marginTop: 18 }}><Link className="btn primaire" href={`${base}?onglet=send`}>Review and send</Link></div>
    </div>
  );
}

async function Envoi({ b, u, base }: { b: Broadcast; u: { email: string }; base: string }) {
  const [manque, nombre, listeTags, ctx, sms, moi] = await Promise.all([manques(b), compter(b.channel, b.include_tags, b.exclude_tags), tags(), contexteEmail(), lireExpediteurSms(), contactParEmail(u.email)]);
  const noms = (ids: string[]) => listeTags.filter((t) => ids.includes(t.id)).map((t) => t.name).join(', ');
  const tz = fuseau(), maintenant = new Date(), demain = versUtc(plusJours(enLocal(maintenant, tz), 1), 9, 0, tz);
  const regler = (m: string) => (m === SANS_ADRESSE ? ['/studio/reglages', 'Add my address'] : /SMS settings/.test(m) ? ['/studio/sms?onglet=settings', 'Open SMS settings'] : [base, 'Write it']);
  return (
    <div className="volets">
      {manque.map((m) => { const [href, label] = regler(m); return <div key={m} className="message info pas-pret" style={{ marginBottom: 0 }}><span>{m === SANS_ADRESSE ? 'Add your postal address to send marketing emails. The law requires it at the bottom of each one.' : m}</span><Link className="btn sm" href={href}>{label}</Link></div>; })}
      <div className="carte pad">
        <dl className="resume">
          {b.channel === 'email' ? <><dt>Subject</dt><dd>{b.subject || '—'}</dd><dt>From</dt><dd>{ctx.marque}{ctx.expediteur.email ? ` <${ctx.expediteur.email}>` : ''}</dd></>
            : <><dt>Message</dt><dd>{b.body_md || '—'}</dd><dt>From</dt><dd>{expediteurRegle(sms) || '—'}</dd></>}
          <dt>To</dt><dd>{noms(b.include_tags) || 'Everyone'}{b.exclude_tags.length ? `, except ${noms(b.exclude_tags)}` : ''} <Link className="lien" href={`${base}?onglet=recipients`}>Change</Link></dd>
        </dl>
        <Depart id={b.id} nombre={nombre} pret={!manque.length} date={ecrireDateLocale(demain, tz)} min={ecrireDateLocale(maintenant, tz)} fuseau={tz.split('/').pop()!.replace(/_/g, ' ')} />
      </div>
      <div className="carte pad">
        <FormAdmin action={essaiBroadcast} bouton={b.channel === 'sms' ? 'Text me a test' : 'Send me a test'} enCours="Sending…">
          <input type="hidden" name="id" value={b.id} />
          {b.channel === 'sms' ? <label className="champ"><span>Your phone number</span><input className="input" name="tel" type="tel" defaultValue={moi?.phone ?? ''} placeholder="+44 7700 900123" maxLength={40} required /></label>
            : <p className="muted">Check it in your own inbox first, at <b>{u.email}</b>.</p>}
        </FormAdmin>
      </div>
    </div>
  );
}

async function Programme({ b }: { b: Broadcast }) {
  const n = await compter(b.channel, b.include_tags, b.exclude_tags);
  const du = new Date(b.scheduled_at!).getTime() <= Date.now();
  return (
    <div className="carte pad">
      <p style={{ marginBottom: 16 }}>{du ? 'Sending starts in a few seconds.' : <>Goes out on <b>{dateHeure(b.scheduled_at)}</b>. <b className="tnum">{n.toLocaleString('en-US')}</b> {n === 1 ? 'person matches' : 'people match'} today.</>}</p>
      <form action={annulerProgramme}><input type="hidden" name="id" value={b.id} /><BoutonEnvoi className="btn" enCours="Cancelling…">Cancel and edit</BoutonEnvoi></form>
    </div>
  );
}

async function Resultats({ b }: { b: Broadcast }) {
  const c = (await chiffres([b.id])).get(b.id) ?? ZERO;
  const liens = b.channel === 'email' ? await clicsParLien(b.id) : [];
  const traites = c.prevus - c.enAttente;
  const tuiles: [string, string, string][] = b.channel === 'email'
    ? [['Sent', c.envoyes.toLocaleString('en-US'), c.echecs + c.nonEnvoyes ? `${c.echecs + c.nonEnvoyes} not sent` : `of ${c.prevus.toLocaleString('en-US')}`], ['Opened', part(c.ouverts, c.envoyes), `${c.ouverts} ${c.ouverts === 1 ? 'person' : 'people'}`], ['Clicked', part(c.clics, c.envoyes), `${c.clics} ${c.clics === 1 ? 'person' : 'people'}`], ['Unsubscribed', part(c.desinscrits, c.envoyes), `${c.desinscrits} ${c.desinscrits === 1 ? 'person' : 'people'}`]]
    : [['Sent', c.envoyes.toLocaleString('en-US'), c.echecs + c.nonEnvoyes ? `${c.echecs + c.nonEnvoyes} not sent` : `of ${c.prevus.toLocaleString('en-US')}`], ['Delivered', part(c.remis, c.envoyes), `${c.remis} ${c.remis === 1 ? 'person' : 'people'}`], ['Segments', c.segments.toLocaleString('en-US'), c.envoyes ? `${(c.segments / c.envoyes).toFixed(1)} per text` : '—']];
  return (
    <>
      {b.status === 'sending' ? (
        <div className="carte pad" style={{ marginBottom: 18 }}>
          <b>{c.retenus && c.retenus === c.enAttente ? `${c.retenus.toLocaleString('en-US')} waiting for sending hours` : `${traites.toLocaleString('en-US')} of ${c.prevus.toLocaleString('en-US')} done`}</b>
          <div className="avance"><i style={{ width: `${c.prevus ? Math.round((traites / c.prevus) * 100) : 0}%` }} /></div>
          {b.error ? <p className="message erreur" style={{ marginBottom: 12 }}>Paused, trying again soon. {b.error}</p> : null}
          <Confirmer action={arreterEnvoi} champs={{ id: b.id }} label="Stop sending" question={`${c.enAttente.toLocaleString('en-US')} ${c.enAttente === 1 ? 'person' : 'people'} won't get it. Stop?`} enCours="Stopping…" classe="btn sm" />
        </div>
      ) : null}
      <div className={`tuiles${tuiles.length === 3 ? ' trois' : ''}`}>{tuiles.map(([t, v, s]) => <div key={t} className="carte tuile"><small>{t}</small><b>{v}</b><span>{s}</span></div>)}</div>
      {liens.length ? (
        <div className="carte tableau-boite"><table className="tableau"><thead><tr><th>Link</th><th className="nombre">People</th></tr></thead>
          <tbody>{liens.map((l) => <tr key={l.url}><td className="lien-clique">{l.url}</td><td className="nombre">{l.personnes}</td></tr>)}</tbody></table></div>
      ) : null}
    </>
  );
}

async function Message({ b }: { b: Broadcast }) {
  if (b.channel === 'sms') return <div className="carte pad"><p className="sms-bulle">{b.body_md}</p></div>;
  const r = await apercuEmail({ subject: b.subject, preview: b.preview, body_md: b.body_md, theme: 'light' });
  return <div className="apercu"><p className="apercu-objet"><b>{r.subject}</b></p><Cadre html={r.html} titre="Email" /></div>;
}

