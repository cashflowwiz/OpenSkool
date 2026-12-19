'use client';
// Le départ d'un envoi : maintenant ou à une date, puis une confirmation qui dit combien de personnes le recevront.
import { useActionState, useState } from 'react';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { lancerBroadcast } from '@/app/studio/emails/actions';

type Etat = { ok?: string; erreur?: string };

export default function Depart({ id, nombre, pret, date, min, fuseau }: { id: string; nombre: number; pret: boolean; date: string; min: string; fuseau: string }) {
  const [etat, agir] = useActionState(lancerBroadcast, {} as Etat);
  const [plusTard, setPlusTard] = useState(false);
  const [quand, setQuand] = useState(date);
  // La confirmation vaut pour ce nombre-là : s'il change, il faut la redonner.
  const [confirme, setConfirme] = useState<number | null>(null);
  const gens = `${nombre.toLocaleString('en-US')} ${nombre === 1 ? 'person' : 'people'}`;
  const lisible = quand ? new Date(`${quand}:00Z`).toLocaleString('en-US', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <form action={agir} className="form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="attendu" value={nombre} />
      <input type="hidden" name="quand" value={plusTard ? 'plus-tard' : 'maintenant'} />
      <input type="hidden" name="date" value={quand} />
      <div className="choix" role="group" aria-label="When">
        <button type="button" aria-pressed={!plusTard} onClick={() => { setPlusTard(false); setConfirme(null); }}>Now</button>
        <button type="button" aria-pressed={plusTard} onClick={() => { setPlusTard(true); setConfirme(null); }}>Later</button>
      </div>
      {plusTard ? <label className="champ" style={{ maxWidth: 280 }}><span>Date and time</span><input className="input" type="datetime-local" value={quand} min={min} onChange={(e) => { setQuand(e.target.value); setConfirme(null); }} /><small>{fuseau} time</small></label> : null}
      {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      {confirme === nombre ? (
        <div className="demander" role="alertdialog" aria-label="Confirm">
          <span>{plusTard ? `Send on ${lisible}? ${gens} match today.` : `Send to ${gens} now?`}</span>
          <button type="button" className="btn" onClick={() => setConfirme(null)}>Cancel</button>
          <BoutonEnvoi enCours={plusTard ? 'Scheduling…' : 'Sending…'}>{plusTard ? 'Schedule' : `Send to ${gens}`}</BoutonEnvoi>
        </div>
      ) : (
        <div><button type="button" className="btn primaire" disabled={!pret || (!plusTard && nombre === 0) || (plusTard && !quand)} onClick={() => setConfirme(nombre)}>{plusTard ? 'Schedule' : `Send to ${gens}`}</button></div>
      )}
    </form>
  );
}
