// Le programme d'une formation, en liste de leçons, avec la leçon en cours mise en avant.
import Link from 'next/link';
import type { Section } from '@/lib/contenu';
import { Cadenas, Coche, Sablier } from './icones';

export default function Programme({ sections, slugProduit, courante, acces, admin }: { sections: Section[]; slugProduit: string; courante?: string; acces: boolean; admin: boolean }) {
  return (
    <>
      {sections.map((s) => (
        <div key={s.id} className="section-bloc">
          <h3>{s.title}</h3>
          {s.lecons.length === 0 ? <div className="lecon-ligne a-venir"><span className="num"><Sablier size={13} /></span><span className="t">Coming soon</span></div> : null}
          {s.lecons.map((l) => {
            if (!l.published && !admin) {
              return <div key={l.id} className="lecon-ligne a-venir"><span className="num"><Sablier size={13} /></span><span className="t">{l.title}</span></div>;
            }
            // Le numéro repart à 1 dans chaque section et ne compte que les leçons publiées : le même pour tous.
            const ouverte = acces || l.is_free_preview;
            return (
              <Link key={l.id} href={`/p/${slugProduit}/${l.slug}`} className={`lecon-ligne${ouverte ? '' : ' verrouillee'}`} aria-current={l.slug === courante ? 'page' : undefined}>
                <span className={`num${l.faite ? ' fait' : ouverte ? '' : ' ferme'}`}>{l.faite ? <Coche size={13} /> : !l.published ? <Sablier size={13} /> : ouverte ? s.lecons.filter((x) => x.published).indexOf(l) + 1 : <Cadenas size={12} />}</span>
                <span className="t">{l.title}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}
