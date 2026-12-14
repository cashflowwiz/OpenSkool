'use client';
// La cloche ouvre un menu déroulant des notifications, en haut à droite ; il se ferme au clic dehors et avec Échap.
import { useEffect, useRef, useState } from 'react';
import { Cloche } from './icones';
import { toutLire } from '@/app/actions';

interface Notif { id: string; title: string; body: string; quand: string; lue: boolean }

export default function MenuNotifs({ notifs, n }: { notifs: Notif[]; n: number }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('mousedown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('mousedown', dehors); document.removeEventListener('keydown', echap); };
  }, [ouvert]);

  return (
    <div className="menu-notifs" ref={ref}>
      <button type="button" className="cloche" aria-expanded={ouvert} aria-haspopup="true"
        aria-label={n ? `Notifications, ${n} non lues` : 'Notifications'} onClick={() => setOuvert(!ouvert)}>
        <Cloche size={19} />
        {n > 0 ? <span className="pastille">{n > 9 ? '9+' : n}</span> : null}
      </button>
      {ouvert ? (
        <div className="menu-notifs-panneau" role="menu">
          <div className="menu-notifs-tete">
            <b>Notifications</b>
            {n ? <form action={toutLire}><button type="submit" className="btn discret sm">Tout marquer comme lu</button></form> : null}
          </div>
          {notifs.length === 0 ? (
            <p className="menu-notifs-vide">Rien de neuf.</p>
          ) : (
            <div className="notifs">
              {notifs.map((x) => (
                <a key={x.id} href={`/notifications/${x.id}`} className={`notif${x.lue ? ' lue' : ''}`} role="menuitem">
                  <span className="point" />
                  <span className="t"><b>{x.title}</b>{x.body ? <p>{x.body}</p> : null}</span>
                  <span className="faint small" style={{ whiteSpace: 'nowrap' }}>{x.quand}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
