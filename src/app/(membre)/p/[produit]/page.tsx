import Couverture from '@/components/Couverture';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { ouvrable, produitParSlug, programme } from '@/lib/contenu';
import Nav from '@/components/Nav';
import { Cadenas, Coche, Fleche, Sablier } from '@/components/icones';
import Pied from '@/components/Pied';

export default async function PageProduit({ params }: { params: Promise<{ produit: string }> }) {
  const { produit: slug } = await params;
  const u = await exigerUtilisateur(`/p/${slug}`);
  const p = await produitParSlug(slug, u);
  if (!p) notFound();
  const sections = await programme(p.id, u);
  const lecons = sections.flatMap((s) => s.lecons).filter((l) => ouvrable(l, u));
  const faites = lecons.filter((l) => l.faite).length;
  const pct = lecons.length ? Math.round((faites / lecons.length) * 100) : 0;
  const prochaine = lecons.find((l) => !l.faite) ?? lecons[0];
  const apercu = lecons.find((l) => l.is_free_preview);

  return (
    <>
      <Nav u={u} actif="formations" />
      <main className="page">
        <div className="produit-tete">
          <div>
            <Link href="/accueil" className="small muted">← Courses</Link>
            <h1 className="titre-page" style={{ marginTop: 10 }}>{p.title}</h1>
            {p.description ? <p className="sous-titre" style={{ maxWidth: 620 }}>{p.description}</p> : null}
            {p.acces ? (
              <div style={{ marginTop: 22, maxWidth: 420 }}>
                <div className={`barre${pct === 100 ? ' vert' : ''}`}><i style={{ width: `${pct}%` }} /></div>
                <div className="barre-legende"><span>{faites} / {lecons.length} lesson{lecons.length === 1 ? '' : 's'} completed</span><span>{pct} %</span></div>
                {prochaine ? (
                  <Link href={`/p/${p.slug}/${prochaine.slug}`} className="btn primaire lg" style={{ marginTop: 18 }}>
                    {faites === 0 ? 'Start' : pct === 100 ? 'Start over' : 'Continue'} <Fleche size={16} />
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="ligne" style={{ marginTop: 22 }}>
                {p.buy_url ? <a href={p.buy_url} className="btn primaire lg" target="_blank" rel="noopener noreferrer"><Cadenas size={16} /> Unlock the course</a> : null}
                {apercu ? <Link href={`/p/${p.slug}/${apercu.slug}`} className="btn lg">Watch a free lesson</Link> : null}
              </div>
            )}
          </div>
          <div className="couverture">
            {p.cover_url ? <Couverture src={p.cover_url} prioritaire /> : null}<span className={`lettre${p.title.length > 16 ? ' longue' : ''}`}>{p.title}</span>
          </div>
        </div>

        {sections.length === 0 ? (
          <div className="carte vide"><b>The program is coming soon</b>The first lessons are in the works.</div>
        ) : (
          <div className="programme-liste">
            {sections.map((s) => (
              <div key={s.id} className="section-bloc">
                <h3>{s.title}</h3>
                <div className="carte lecons">
                  {s.lecons.length === 0 ? (
                    <div className="lecon-ligne a-venir"><span className="num"><Sablier size={13} /></span><span className="t">Coming soon</span></div>
                  ) : null}
                  {s.lecons.map((l) => {
                    if (!ouvrable(l, u)) {
                      return (
                        <div key={l.id} className="lecon-ligne a-venir">
                          <span className="num"><Sablier size={13} /></span>
                          <span className="t">{l.title}</span>
                          <span className="badge">Coming soon</span>
                        </div>
                      );
                    }
                    // Le numéro repart à 1 dans chaque section et ne compte que les leçons publiées : le même pour tous.
                    const ouverte = p.acces || l.is_free_preview;
                    return (
                      <Link key={l.id} href={`/p/${p.slug}/${l.slug}`} className={`lecon-ligne${ouverte ? '' : ' verrouillee'}`}>
                        <span className={`num${l.faite ? ' fait' : ouverte ? '' : ' ferme'}`}>{l.faite ? <Coche size={13} /> : !l.published ? <Sablier size={13} /> : ouverte ? s.lecons.filter((x) => x.published).indexOf(l) + 1 : <Cadenas size={12} />}</span>
                        <span className="t">{l.title}</span>
                        {!l.published ? <span className="badge">Coming soon</span> : null}
                        {!p.acces && l.is_free_preview ? <span className="badge violet">Free</span> : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      <Pied />
    </>
  );
}
