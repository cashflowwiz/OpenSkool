'use client';
// Le bouton clair / sombre de la barre du haut. Le choix est gardé un an dans le cookie « theme », lu par le layout
// pour poser data-theme sur <html> dès le premier rendu (pas d'éclair de l'autre thème). Sans choix, l'appareil décide.
import { Soleil, Lune } from './icones';

export default function BoutonTheme() {
  function basculer() {
    const html = document.documentElement;
    const actuel = html.dataset.theme ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const suivant = actuel === 'dark' ? 'light' : 'dark';
    html.dataset.theme = suivant;
    document.cookie = `theme=${suivant}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  }
  return (
    <button type="button" className="theme" onClick={basculer} aria-label="Switch between light and dark mode" title="Light / dark mode">
      <span className="soleil"><Soleil size={19} /></span>
      <span className="lune"><Lune size={19} /></span>
    </button>
  );
}
