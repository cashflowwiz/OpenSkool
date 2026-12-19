'use client';
// Un e-mail affiché tel qu'il arrive, dans un cadre isolé de la page : aucun script, aucun lien actif, à sa hauteur.
import { useEffect, useRef, useState } from 'react';

export default function Cadre({ html, titre }: { html: string; titre: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [hauteur, setHauteur] = useState(420);
  const suivi = useRef<ResizeObserver>(undefined);
  // Les images arrivent après le texte, et le texte se replie quand la fenêtre rétrécit : la hauteur suit le contenu.
  const suivre = () => {
    const corps = ref.current?.contentDocument?.body;
    suivi.current?.disconnect();
    if (!corps) return;
    suivi.current = new ResizeObserver(() => setHauteur(Math.max(200, corps.scrollHeight)));
    suivi.current.observe(corps);
  };
  // Servie par le serveur, la page peut avoir chargé le cadre avant que ce composant ne s'éveille.
  useEffect(() => { suivre(); return () => suivi.current?.disconnect(); }, []);
  return <iframe ref={ref} className="cadre" title={titre} srcDoc={html} sandbox="allow-same-origin" tabIndex={-1} style={{ height: hauteur }} onLoad={suivre} />;
}
