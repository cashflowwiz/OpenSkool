'use client';
// La barre d'onglets. Sur téléphone elle déborde : l'onglet ouvert y est toujours ramené à l'écran.
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { montrerActif } from './montrer-actif';

export default function NavOnglets({ actif, style, children }: { actif: string; style?: CSSProperties; children: ReactNode }) {
  const barre = useRef<HTMLElement>(null);
  useEffect(() => montrerActif(barre.current, '[aria-selected="true"]'), [actif]);
  return <nav ref={barre} className="onglets" role="tablist" style={style}>{children}</nav>;
}
