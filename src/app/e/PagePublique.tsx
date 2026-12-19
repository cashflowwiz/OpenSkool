// Le cadre des petites pages qu'on ouvre depuis un e-mail ou un SMS : la marque, une phrase, un bouton.
import type { ReactNode } from 'react';
import Logo from '@/components/Logo';
import Pied from '@/components/Pied';

export default function PagePublique({ titre, texte, children }: { titre: string; texte?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <main className="connexion">
        <div className="carte boite">
          <Logo />
          <h1>{titre}</h1>
          {texte ? <p className="muted" style={{ marginBottom: children ? 22 : 0, overflowWrap: 'anywhere' }}>{texte}</p> : null}
          {children ? <div className="form">{children}</div> : null}
        </div>
      </main>
      <Pied />
    </>
  );
}
export const META = { robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
