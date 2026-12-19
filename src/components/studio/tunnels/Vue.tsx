'use client';
// Signale l'affichage d'une étape (/f/vue) : le visiteur unique et sa provenance, posés par le serveur en cookies.
import { useEffect, useRef } from 'react';

export default function Vue({ etape }: { etape: string }) {
  const faite = useRef('');
  useEffect(() => {
    if (faite.current === etape) return;
    faite.current = etape;
    fetch(`${process.env.NEXT_PUBLIC_BASE ?? ''}/f/vue`, {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ etape, adresse: (location.pathname + location.search).slice(0, 1500), referent: document.referrer.slice(0, 500) }),
    }).catch(() => {});
  }, [etape]);
  return null;
}
