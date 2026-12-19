// Le cadre des pages de paiement du site (retour, merci, carte, abonnement) : la marque, un titre, une carte.
import type { ReactNode } from 'react';
import Logo from '@/components/Logo';
import './caisse.css';

export default function CadrePaiement({ titre, sous, children }: { titre: string; sous?: ReactNode; children?: ReactNode }) {
  return (
    <main className="ve-page ve">
      <div>
        <Logo />
        <div><h1>{titre}</h1>{sous ? <p>{sous}</p> : null}</div>
        {children}
      </div>
    </main>
  );
}
