'use client';
// Les liens de la barre du haut. Sur téléphone ils débordent : celui de la page ouverte est ramené à l'écran.
import { useEffect, useRef, type ReactNode } from 'react';
import { montrerActif } from './montrer-actif';

export default function NavLiens({ actif, children }: { actif?: string; children: ReactNode }) {
  const barre = useRef<HTMLElement>(null);
  useEffect(() => montrerActif(barre.current, '[aria-current="page"]'), [actif]);
  return <nav ref={barre} className="nav-liens">{children}</nav>;
}
