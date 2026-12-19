'use client';
// La barre d'onglets. Sur téléphone elle déborde : l'onglet ouvert y est toujours ramené à l'écran.
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

export default function NavOnglets({ actif, style, children }: { actif: string; style?: CSSProperties; children: ReactNode }) {
  const barre = useRef<HTMLElement>(null);
  useEffect(() => {
    const b = barre.current;
    const o = b?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!b || !o) return;
    const B = b.getBoundingClientRect(), O = o.getBoundingClientRect();
    if (O.left < B.left || O.right > B.right) b.scrollLeft += O.left - B.left - (B.width - O.width) / 2;
  }, [actif]);
  return <nav ref={barre} className="onglets" role="tablist" style={style}>{children}</nav>;
}
