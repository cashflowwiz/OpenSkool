'use client';
// Les réglages de l'étape choisie. Chaque changement rend une nouvelle étape, avec le même identifiant.
import { useState } from 'react';
import { CHAMPS_MODIFIABLES, LIMITES, UNITES, type Condition, type Duree, type Etape, type EtapeDe, type Unite } from '@/lib/studio/automatisations/modele';
import { JOURS_COURTS } from '@/lib/studio/automatisations/phrases';
import { ChampsEvenement, Liste, ListeTags, optionsChamps, optionsEmails, optionsOffres, useDonnees } from './Champs';
import { Croix } from '@/components/icones';

const VARIABLES = <small>Use {'{{first_name|there}}'} for their first name, with “there” when it’s unknown.</small>;

function ChampDuree({ label, valeur, changer }: { label: string; valeur: Duree; changer: (d: Duree) => void }) {
  // Ce qui est tapé peut être vide un instant : la valeur ne change qu'avec un nombre entier.
  const [texte, setTexte] = useState(String(valeur.amount));
  return (
    <div className="champ"><span>{label}</span>
      <div className="ligne serre">
        <input className="input auto-nombre" type="number" min={1} max={100000} step={1} aria-label="Number" value={texte} onBlur={() => setTexte(String(valeur.amount))}
          onChange={(e) => { setTexte(e.target.value); const n = Math.round(Number(e.target.value)); if (n >= 1) changer({ amount: n, unit: valeur.unit }); }} />
        <select className="select" aria-label="Unit" value={valeur.unit} onChange={(e) => changer({ amount: valeur.amount, unit: e.target.value as Unite })}>
          {UNITES.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
    </div>
  );
}

function Attente({ e, changer }: { e: EtapeDe<'wait'>; changer: (e: Etape) => void }) {
  const { fuseau } = useDonnees();
  const base = { id: e.id, type: 'wait' as const };
  const mode = (m: string) => {
    if (m === 'date') changer({ ...base, mode: 'date', at: '' });
    else if (m === 'weekday') changer({ ...base, mode: 'weekday', days: [1, 2, 3, 4, 5], time: '09:00' });
    else if (m === 'event') changer({ ...base, mode: 'event', event: null, amount: 3, unit: 'days', on_timeout: 'continue' });
    else changer({ ...base, mode: 'duration', amount: 1, unit: 'days' });
  };
  return (
    <>
      <label className="champ"><span>Wait</span>
        <select className="select" value={e.mode} onChange={(x) => mode(x.target.value)}>
          <option value="duration">For a time</option>
          <option value="weekday">Until a day and time</option>
          <option value="date">Until a date</option>
          <option value="event">Until something happens</option>
        </select>
      </label>
      {e.mode === 'duration' ? <ChampDuree label="How long" valeur={e} changer={(d) => changer({ ...e, ...d })} /> : null}
      {e.mode === 'date' ? (
        <label className="champ"><span>Date and time</span>
          <input className="input" type="datetime-local" value={e.at} onChange={(x) => changer({ ...e, at: x.target.value.slice(0, 16) })} />
          <small>Time zone: {fuseau}. Anyone who gets here later continues right away.</small>
        </label>
      ) : null}
      {e.mode === 'weekday' ? (
        <>
          <div className="champ"><span>Days</span>
            <div className="auto-jours">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} type="button" className="btn sm" aria-pressed={e.days.includes(d)} onClick={() => changer({ ...e, days: e.days.includes(d) ? e.days.filter((x) => x !== d) : [...e.days, d].sort() })}>{JOURS_COURTS[d]}</button>
              ))}
            </div>
          </div>
          <label className="champ"><span>Time</span>
            <input className="input" type="time" required value={e.time} onChange={(x) => { if (x.target.value) changer({ ...e, time: x.target.value.slice(0, 5) }); }} />
            <small>Time zone: {fuseau}</small>
          </label>
        </>
      ) : null}
      {e.mode === 'event' ? (
        <>
          <ChampsEvenement label="Until" valeur={e.event} dansLeFil changer={(event) => changer({ ...e, event })} />
          <ChampDuree label="For at most" valeur={e} changer={(d) => changer({ ...e, ...d })} />
          <label className="champ"><span>If it didn’t happen by then</span>
            <select className="select" value={e.on_timeout} onChange={(x) => changer({ ...e, on_timeout: x.target.value as 'continue' | 'exit' })}>
              <option value="continue">Continue</option><option value="exit">Exit the automation</option>
            </select>
          </label>
        </>
      ) : null}
    </>
  );
}

const CONDITIONS: { type: Condition['type']; label: string; neuve: Condition }[] = [
  { type: 'tag', label: 'Tag', neuve: { type: 'tag', not: false, tag_id: null } },
  { type: 'field', label: 'Contact field', neuve: { type: 'field', not: false, field: '', op: 'equals', value: '' } },
  { type: 'bought', label: 'Purchase', neuve: { type: 'bought', not: false, offer_id: null, any: true } },
  { type: 'opened', label: 'Email opened', neuve: { type: 'opened', not: false, email_step: null } },
  { type: 'clicked', label: 'Email clicked', neuve: { type: 'clicked', not: false, email_step: null } },
  { type: 'email_status', label: 'Email status', neuve: { type: 'email_status', not: false, value: 'active' } },
  { type: 'sms_status', label: 'SMS status', neuve: { type: 'sms_status', not: false, value: 'opted_in' } },
];
// Ce que disent « oui » et « non » pour chaque condition.
const SENS: Record<Condition['type'], [string, string]> = {
  tag: ['Has', 'Doesn’t have'], field: ['Is', 'Is not'], bought: ['Bought', 'Hasn’t bought'], opened: ['Opened', 'Didn’t open'], clicked: ['Clicked', 'Didn’t click'],
  email_status: ['Is', 'Is not'], sms_status: ['Is', 'Is not'],
};

function ChampsCondition({ x, changer }: { x: Condition; changer: (c: Condition) => void }) {
  const { choix, etapes } = useDonnees();
  const sens = x.type === 'field' ? { equals: ['Is', 'Is not'], contains: ['Contains', 'Doesn’t contain'], set: ['Is filled in', 'Is empty'] }[x.op] : SENS[x.type];
  return (
    <>
      <label className="champ"><span>Check</span>
        <select className="select" value={x.type} onChange={(e) => changer(CONDITIONS.find((c) => c.type === e.target.value)!.neuve)}>
          {CONDITIONS.map((c) => <option key={c.type} value={c.type}>{c.label}</option>)}
        </select>
      </label>
      {x.type === 'field' ? (
        <>
          <Liste label="Field" valeur={x.field} options={optionsChamps(choix)} vide="Choose a field…" changer={(v) => changer({ ...x, field: v ?? '' })} />
          <label className="champ"><span>Compare</span>
            <select className="select" value={x.op} onChange={(e) => changer({ ...x, op: e.target.value as 'equals' | 'contains' | 'set' })}>
              <option value="equals">With an exact value</option><option value="contains">With a part of it</option><option value="set">Filled in or empty</option>
            </select>
          </label>
        </>
      ) : null}
      <label className="champ"><span>Answer</span>
        <select className="select" value={x.not ? '1' : '0'} onChange={(e) => changer({ ...x, not: e.target.value === '1' })}>
          <option value="0">{sens[0]}</option><option value="1">{sens[1]}</option>
        </select>
      </label>
      {x.type === 'tag' ? <ListeTags valeur={x.tag_id} changer={(v) => changer({ ...x, tag_id: v })} /> : null}
      {x.type === 'field' && x.op !== 'set' ? (
        <label className="champ"><span>Value</span><input className="input" maxLength={LIMITES.texte} value={x.value} onChange={(e) => changer({ ...x, value: e.target.value })} /></label>
      ) : null}
      {x.type === 'bought' ? <Liste label="Offer" valeur={x.any ? null : x.offer_id} options={optionsOffres(choix, x.offer_id)} vide="Any offer" changer={(v) => changer({ ...x, offer_id: v, any: !v })} /> : null}
      {x.type === 'opened' || x.type === 'clicked' ? <Liste label="Email from this automation" valeur={x.email_step} options={optionsEmails(etapes)} vide="Any of them" changer={(v) => changer({ ...x, email_step: v })} /> : null}
      {x.type === 'email_status' ? (
        <label className="champ"><span>Status</span>
          <select className="select" value={x.value} onChange={(e) => changer({ ...x, value: e.target.value as typeof x.value })}>
            <option value="active">Subscribed</option><option value="unconfirmed">Unconfirmed</option><option value="unsubscribed">Unsubscribed</option><option value="bounced">Bounced</option><option value="complained">Marked as spam</option>
          </select>
        </label>
      ) : null}
      {x.type === 'sms_status' ? (
        <label className="champ"><span>Status</span>
          <select className="select" value={x.value} onChange={(e) => changer({ ...x, value: e.target.value as typeof x.value })}>
            <option value="opted_in">Agreed to SMS</option><option value="opted_out">Stopped SMS</option><option value="none">Never asked</option>
          </select>
        </label>
      ) : null}
    </>
  );
}

function ValeurChamp({ e, changer }: { e: EtapeDe<'set_field'>; changer: (e: Etape) => void }) {
  const { choix } = useDonnees();
  const c = choix.champs.find((x) => x.key === e.field);
  const poser = (value: string) => changer({ ...e, value });
  return (
    <label className="champ"><span>New value</span>
      {c?.type === 'checkbox' ? <select className="select" value={e.value === 'true' ? 'true' : ''} onChange={(x) => poser(x.target.value)}><option value="true">Yes</option><option value="">No</option></select>
        : c?.type === 'select' ? <select className="select" value={e.value} onChange={(x) => poser(x.target.value)}><option value="">Empty</option>{c.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
          : <input className="input" type={c?.type === 'number' ? 'number' : c?.type === 'date' ? 'date' : 'text'} step="any" maxLength={LIMITES.texte} value={e.value} onChange={(x) => poser(x.target.value)} />}
      {c && ['checkbox', 'select'].includes(c.type) ? null : <small>Leave it empty to clear the field.</small>}
    </label>
  );
}

export default function ReglagesEtape({ e, changer, automatisation }: { e: Etape; changer: (e: Etape) => void; automatisation: string }) {
  const { choix } = useDonnees();
  switch (e.type) {
    case 'send_email': return (
      <>
        <label className="champ"><span>Subject</span><input className="input" maxLength={LIMITES.sujet} value={e.subject} onChange={(x) => changer({ ...e, subject: x.target.value })} /></label>
        <label className="champ"><span>Preview text</span><input className="input" maxLength={LIMITES.sujet} value={e.preview} onChange={(x) => changer({ ...e, preview: x.target.value })} /><small>Shown after the subject in the inbox.</small></label>
        <label className="champ"><span>Message</span><textarea className="textarea auto-message" maxLength={LIMITES.corps} value={e.body_md} onChange={(x) => changer({ ...e, body_md: x.target.value })} />{VARIABLES}<small>**bold**, [link](https://example.com), - list</small></label>
      </>
    );
    case 'send_sms': return (
      <label className="champ"><span>Message</span><textarea className="textarea" maxLength={LIMITES.sms} value={e.body} onChange={(x) => changer({ ...e, body: x.target.value })} /><small className="tnum">{e.body.length} / {LIMITES.sms} characters</small>{VARIABLES}</label>
    );
    case 'notify_team': return (
      <>
        <label className="champ"><span>To</span><input className="input" inputMode="email" maxLength={LIMITES.texte} placeholder="team@example.com" value={e.to} onChange={(x) => changer({ ...e, to: x.target.value })} /><small>Up to 5 addresses, separated by commas.</small></label>
        <label className="champ"><span>Subject</span><input className="input" maxLength={LIMITES.sujet} value={e.subject} onChange={(x) => changer({ ...e, subject: x.target.value })} /></label>
        <label className="champ"><span>Message</span><textarea className="textarea" maxLength={5000} value={e.body} onChange={(x) => changer({ ...e, body: x.target.value })} /><small>{'{{first_name}}'}, {'{{last_name}}'}, {'{{email}}'} and {'{{phone}}'} are replaced with the contact’s details.</small></label>
      </>
    );
    case 'add_tag': case 'remove_tag': return <ListeTags valeur={e.tag_id} changer={(tag_id) => changer({ ...e, tag_id })} />;
    case 'enroll_sequence': case 'leave_sequence': return <Liste label="Sequence" valeur={e.sequence_id} options={choix.sequences.map((s) => ({ id: s.id, nom: s.name }))} vide="Choose a sequence…" changer={(sequence_id) => changer({ ...e, sequence_id })} creer={{ href: '/studio/emails?onglet=sequences', texte: 'Create a sequence' }} />;
    case 'set_field': return (
      <>
        <Liste label="Field" valeur={e.field} options={optionsChamps(choix).filter((o) => CHAMPS_MODIFIABLES.includes(o.id) || choix.champs.some((c) => c.key === o.id))} vide="Choose a field…" changer={(v) => changer({ ...e, field: v ?? '', value: choix.champs.find((c) => c.key === v)?.type === 'checkbox' ? 'true' : '' })} />
        {e.field ? <ValeurChamp e={e} changer={changer} /> : null}
      </>
    );
    case 'give_course': return (
      <>
        <Liste label="Course" valeur={e.course_id} options={choix.cours.map((c) => ({ id: c.id, nom: c.title }))} vide="Choose a course…" changer={(course_id) => changer({ ...e, course_id })} creer={{ href: '/admin?onglet=contenu', texte: 'Create a course' }} />
        <label className="case"><input type="checkbox" checked={e.welcome} onChange={(x) => changer({ ...e, welcome: x.target.checked })} /><span>Send the welcome email with their login link</span></label>
      </>
    );
    case 'call_url': return (
      <label className="champ"><span>URL</span><input className="input" type="url" inputMode="url" maxLength={1000} placeholder="https://example.com/hook" value={e.url} onChange={(x) => changer({ ...e, url: x.target.value })} /><small>It receives the contact’s details as JSON, by POST.</small></label>
    );
    case 'start_automation': return <Liste label="Automation" valeur={e.automation_id} options={choix.automatisations.filter((a) => a.id !== automatisation).map((a) => ({ id: a.id, nom: a.name }))} vide="Choose an automation…" changer={(automation_id) => changer({ ...e, automation_id })} creer={{ href: '/studio/automatisations', texte: 'Create another automation' }} />;
    case 'exit': return <p className="muted">The contact leaves the automation here.</p>;
    case 'wait': return <Attente e={e} changer={changer} />;
    case 'if': return (
      <>
        {e.conditions.length > 1 ? (
          <label className="champ"><span>Go to “Yes” when</span>
            <select className="select" value={e.match} onChange={(x) => changer({ ...e, match: x.target.value as 'all' | 'any' })}><option value="all">All conditions are met</option><option value="any">At least one is met</option></select>
          </label>
        ) : null}
        {e.conditions.map((c, i) => (
          <fieldset key={i} className="auto-bloc">
            <legend className="sr">Condition {i + 1}</legend>
            {e.conditions.length > 1 ? <button type="button" className="auto-retirer" aria-label={`Remove condition ${i + 1}`} onClick={() => changer({ ...e, conditions: e.conditions.filter((_, j) => j !== i) })}><Croix size={15} /></button> : null}
            <ChampsCondition x={c} changer={(n) => changer({ ...e, conditions: e.conditions.map((y, j) => (j === i ? n : y)) })} />
          </fieldset>
        ))}
        {e.conditions.length < LIMITES.conditions ? <button type="button" className="btn sm auto-ajouter" onClick={() => changer({ ...e, conditions: [...e.conditions, CONDITIONS[0].neuve] })}>Add a condition</button> : null}
      </>
    );
    case 'goal': return (
      <>
        <p className="muted small">When this happens, the contact jumps straight here from any step before it.</p>
        {e.events.map((d, i) => (
          <fieldset key={i} className="auto-bloc">
            <legend className="sr">Event {i + 1}</legend>
            {e.events.length > 1 ? <button type="button" className="auto-retirer" aria-label={`Remove event ${i + 1}`} onClick={() => changer({ ...e, events: e.events.filter((_, j) => j !== i) })}><Croix size={15} /></button> : null}
            <ChampsEvenement label={i ? 'Or when' : 'When'} valeur={d} dansLeFil changer={(n) => changer({ ...e, events: e.events.map((y, j) => (j === i ? n : y)) })} />
          </fieldset>
        ))}
        {e.events.length < LIMITES.declencheurs ? <button type="button" className="btn sm auto-ajouter" onClick={() => changer({ ...e, events: [...e.events, { type: 'tag.added', filter: {} }] })}>Add an event</button> : null}
        <label className="champ"><span>If they get here without it</span>
          <select className="select" value={e.otherwise} onChange={(x) => changer({ ...e, otherwise: x.target.value as 'continue' | 'wait' | 'exit' })}><option value="continue">Continue</option><option value="wait">Wait here until it happens</option><option value="exit">Exit the automation</option></select>
        </label>
      </>
    );
  }
}
