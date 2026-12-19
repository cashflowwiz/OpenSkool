'use client';
// Le compte à rebours d'une page. Il part de l'heure du serveur et mesure le temps écoulé depuis l'affichage : l'horloge
// de l'appareil, souvent fausse, n'y change rien.
import { useEffect, useState } from 'react';

export default function CompteARebours({ fin, maintenant, label, a, alafin, message, vers }: {
  fin: number; maintenant: number; label: string; a: 'left' | 'center' | 'right'; alafin: 'zero' | 'message' | 'step'; message: string; vers: string | null;
}) {
  const [reste, setReste] = useState(Math.max(0, fin - maintenant));
  useEffect(() => {
    const depart = performance.now();
    const maj = () => {
      const r = Math.max(0, fin - maintenant - (performance.now() - depart));
      setReste(r);
      if (r === 0) { clearInterval(tic); if (vers) window.location.replace(vers); }
    };
    const tic = setInterval(maj, 1000);
    maj();
    return () => clearInterval(tic);
  }, [fin, maintenant, vers]);

  if (reste === 0 && alafin === 'message' && message) return <p className="tp-rebours-fin" data-align={a}>{message}</p>;
  const s = Math.floor(reste / 1000);
  const parts: [number, string][] = [[Math.floor(s / 86400), 'days'], [Math.floor(s / 3600) % 24, 'hours'], [Math.floor(s / 60) % 60, 'minutes'], [s % 60, 'seconds']];
  return (
    <div className="tp-rebours" data-align={a}>
      {label ? <p>{label}</p> : null}
      <div role="timer">
        {(parts[0][0] ? parts : parts.slice(1)).map(([n, nom]) => <span key={nom}><b>{String(n).padStart(2, '0')}</b><small>{nom}</small></span>)}
      </div>
    </div>
  );
}
