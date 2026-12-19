'use client';
// D'où partent les SMS : un numéro, un nom, ou un Messaging Service de Twilio. Seul le champ du choix s'affiche.
import { useState } from 'react';
import { reprendreCoche } from '@/components/reprendre';

interface Expediteur { mode: 'numero' | 'nom' | 'service'; numero: string; nom: string; service: string; reponses: boolean }
const MODES: [Expediteur['mode'], string, string][] = [['numero', 'A phone number', 'People can reply.'], ['nom', 'A name', 'Up to 11 letters. People can\'t reply; each marketing text carries an opt-out link.'], ['service', 'A Messaging Service', 'Twilio picks the sender from your pool.']];

export default function ChoixExpediteur({ e }: { e: Expediteur }) {
  const [mode, setMode] = useState(e.mode);
  return (
    <>
      <fieldset className="champ groupe">
        <legend>Send from</legend>
        {MODES.map(([v, l, d]) => <label key={v} className="case"><input ref={reprendreCoche(mode === v, () => setMode(v))} type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} /><span>{l}<br /><small className="faint">{d}</small></span></label>)}
      </fieldset>
      {mode === 'numero' ? <label className="champ"><span>Twilio number</span><input className="input" name="numero" type="tel" defaultValue={e.numero} placeholder="+1 415 555 0100" maxLength={40} required /></label> : null}
      {mode === 'nom' ? <label className="champ"><span>Name</span><input className="input" name="nom" defaultValue={e.nom} maxLength={11} required /></label> : null}
      {mode === 'service' ? (
        <>
          <label className="champ"><span>Messaging Service SID</span><input className="input" name="service" defaultValue={e.service} placeholder="MG…" maxLength={34} autoComplete="off" required /></label>
          <label className="case"><input type="checkbox" name="reponses" defaultChecked={e.reponses} /><span>People can reply to its senders</span></label>
        </>
      ) : null}
    </>
  );
}
