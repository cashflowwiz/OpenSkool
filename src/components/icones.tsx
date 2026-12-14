// Les icônes, dessinées en ligne (aucune police d'icônes à charger).
type P = { size?: number };
const s = (size = 18) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true });

export const Cloche = ({ size }: P) => <svg {...s(size)}><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>;
export const Cadenas = ({ size }: P) => <svg {...s(size)}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
export const Coche = ({ size }: P) => <svg {...s(size)} strokeWidth={2.6}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const Lecture = ({ size }: P) => <svg {...s(size)}><path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" /></svg>;
export const Gauche = ({ size }: P) => <svg {...s(size)}><path d="M15 18l-6-6 6-6" /></svg>;
export const Droite = ({ size }: P) => <svg {...s(size)}><path d="M9 18l6-6-6-6" /></svg>;
export const PouceHaut = ({ size }: P) => <svg {...s(size)}><path d="M7 10v11" /><path d="M15 5.9L14 10h5.8a2 2 0 0 1 2 2.3l-1.4 7A2 2 0 0 1 18.5 21H7V10l4.4-7.3a1.6 1.6 0 0 1 3.1.8z" /></svg>;
export const PouceBas = ({ size }: P) => <svg {...s(size)}><path d="M17 14V3" /><path d="M9 18.1L10 14H4.2a2 2 0 0 1-2-2.3l1.4-7A2 2 0 0 1 5.5 3H17v11l-4.4 7.3a1.6 1.6 0 0 1-3.1-.8z" /></svg>;
export const Bulle = ({ size }: P) => <svg {...s(size)}><path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" /></svg>;
export const Fleche = ({ size }: P) => <svg {...s(size)}><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></svg>;
export const Externe = ({ size }: P) => <svg {...s(size)}><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>;
export const Liste = ({ size }: P) => <svg {...s(size)}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>;
export const Soleil = ({ size }: P) => <svg {...s(size)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
export const Lune = ({ size }: P) => <svg {...s(size)}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;
export const Sablier = ({ size }: P) => <svg {...s(size)}><path d="M6 2h12M6 22h12" /><path d="M7 2v4.2a3 3 0 0 0 1.2 2.4L12 12l3.8-3.4A3 3 0 0 0 17 6.2V2" /><path d="M7 22v-4.2a3 3 0 0 1 1.2-2.4L12 12l3.8 3.4a3 3 0 0 1 1.2 2.4V22" /></svg>;
export const Epingle = ({ size }: P) => <svg {...s(size)}><path d="M12 17v5" /><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></svg>;
export const Trombone = ({ size }: P) => <svg {...s(size)}><path d="M21.4 11.1l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8" /></svg>;
export const Maillon = ({ size }: P) => <svg {...s(size)}><path d="M9 17H7A5 5 0 0 1 7 7h2" /><path d="M15 7h2a5 5 0 0 1 0 10h-2" /><path d="M8 12h8" /></svg>;
export const VideoIcone = ({ size }: P) => <svg {...s(size)}><rect x="2.5" y="5" width="19" height="14" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" stroke="none" /></svg>;
export const Sondage = ({ size }: P) => <svg {...s(size)}><rect x="4" y="12" width="4" height="8" rx="1" /><rect x="10" y="4" width="4" height="16" rx="1" /><rect x="16" y="9" width="4" height="11" rx="1" /></svg>;
export const Sourire = ({ size }: P) => <svg {...s(size)}><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth={2.6} /></svg>;
export const Croix = ({ size }: P) => <svg {...s(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const Fichier = ({ size }: P) => <svg {...s(size)}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>;

export const Plus = ({ size }: P) => <svg {...s(size)}><path d="M12 5v14M5 12h14" /></svg>;
