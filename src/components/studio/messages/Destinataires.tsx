'use client';
// À qui part l'envoi : tout le monde, ou ceux qui portent un des tags choisis ; moins ceux qui portent un tag exclu. Le
// nombre affiché est compté en base à chaque changement.
import { useState, useTransition } from 'react';
import { enregistrerDestinataires } from '@/app/studio/emails/actions';

interface Tag { id: string; name: string }

export default function Destinataires({ id, canal, tags, inclure, exclure, nombre }: { id: string; canal: 'email' | 'sms'; tags: Tag[]; inclure: string[]; exclure: string[]; nombre: number }) {
  const [choix, setChoix] = useState({ inclure, exclure });
  const [n, setN] = useState<number | null>(nombre);
  const [enCours, commencer] = useTransition();
  const changer = (x: typeof choix) => {
    setChoix(x);
    commencer(async () => { setN(await enregistrerDestinataires(id, x.inclure, x.exclure)); });
  };
  const bascule = (l: string[], t: string) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]);
  const pastille = (nom: string, pose: boolean, clic: () => void, cle: string) => <button key={cle} type="button" className="choix-tag" aria-pressed={pose} onClick={clic}>{nom}</button>;
  return (
    <div className="form">
      <div className="champ" role="group" aria-label="Send to">
        <span>Send to</span>
        <div className="choix-tags">
          {pastille('Everyone', !choix.inclure.length, () => changer({ ...choix, inclure: [] }), 'tous')}
          {tags.map((t) => pastille(t.name, choix.inclure.includes(t.id), () => changer({ ...choix, inclure: bascule(choix.inclure, t.id) }), t.id))}
        </div>
        {choix.inclure.length > 1 ? <small>People with at least one of these tags.</small> : null}
      </div>
      {tags.length ? (
        <div className="champ" role="group" aria-label="Leave out">
          <span>Leave out</span>
          <div className="choix-tags">{tags.map((t) => pastille(t.name, choix.exclure.includes(t.id), () => changer({ ...choix, exclure: bascule(choix.exclure, t.id) }), t.id))}</div>
        </div>
      ) : null}
      <p className={`nombre-envoi${enCours ? ' attend' : ''}`} aria-live="polite">
        {n === null ? 'This broadcast is no longer a draft.' : <><b className="tnum">{n.toLocaleString('en-US')}</b> {n === 1 ? 'person' : 'people'} {canal === 'sms' ? 'who agreed to texts' : 'subscribed to your emails'}</>}
      </p>
    </div>
  );
}
