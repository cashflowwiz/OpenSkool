import Couverture from '@/components/Couverture';
import Link from 'next/link';
import { exigerUtilisateur } from '@/lib/auth';
import { catalogue, ctasActifs, reprendre } from '@/lib/contenu';
import Nav from '@/components/Nav';
import { Cadenas, Lecture, Fleche, Sablier } from '@/components/icones';
import Pied from '@/components/Pied';

export const metadata = { title: 'Courses' };

export default async function Accueil() {
  const u = await exigerUtilisateur('/accueil');
  const [produits, suite, ctas] = await Promise.all([catalogue(u), reprendre(u), ctasActifs()]);
  const miens = produits.filter((p) => p.acces);
  const autres = produits.filter((p) => !p.acces);
  const prenom = u.prenom ?? u.name?.split(' ')[0];

  return (
    <>
      <Nav u={u} actif="formations" />
      <main className="page">
        <div className="entete-page">
          <div>
            <h1 className="titre-page">{prenom ? `Welcome back, ${prenom}` : 'Your courses'}</h1>
          </div>
        </div>

        {suite ? (
          <Link href={`/p/${suite.slugProduit}/${suite.slugLecon}`} className="carte reprendre">
            <span className="icone"><Lecture size={20} /></span>
            <span className="txt">
              <span className="small faint">Resume · {suite.produit}</span>
              <b>{suite.lecon}</b>
            </span>
            <span className="btn primaire">Continue <Fleche size={16} /></span>
          </Link>
        ) : null}

        {produits.length === 0 && ctas.length === 0 ? (
          <div className="carte vide"><b>No courses yet</b>They will show up here as soon as they go live.</div>
        ) : (
          <div className="produits">
            {[...miens, ...autres].map((p) => {
              const pct = p.total ? Math.round((p.faites / p.total) * 100) : 0;
              return (
                <Link key={p.id} href={`/p/${p.slug}`} className={`carte produit${p.acces ? '' : ' verrouille'}`}>
                  <div className="couverture">
                    {p.cover_url ? <Couverture src={p.cover_url} prioritaire /> : null}<span className={`lettre${p.title.length > 16 ? ' longue' : ''}`}>{p.title}</span>
                    {!p.acces ? <span className="cadenas"><span><Cadenas size={20} /></span></span> : null}
                  </div>
                  <div className="corps">
                    <div className="ligne" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                      <h3>{p.title}</h3>
                      {!p.published ? <span className="badge"><Sablier size={12} />Coming soon</span> : null}
                    </div>
                    {p.description ? <p>{p.description}</p> : null}
                    <div className="pied">
                      {p.acces ? (
                        <>
                          <div className={`barre${pct === 100 ? ' vert' : ''}`}><i style={{ width: `${pct}%` }} /></div>
                          <div className="barre-legende"><span>{p.faites} / {p.total} lesson{p.total === 1 ? '' : 's'}</span><span>{pct} %</span></div>
                        </>
                      ) : (
                        <span className="lien small">See the program →</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
            {ctas.map((c) => (
              <a key={c.id} href={c.url} className="carte produit" target="_blank" rel="noopener noreferrer">
                <div className="couverture">
                  {c.image_url ? <Couverture src={c.image_url} prioritaire /> : null}
                  <span className="lettre longue">{c.title}</span>
                </div>
                <div className="corps">
                  <h3>{c.title}</h3>
                  <div className="pied"><span className="btn primaire">{c.button_label}</span></div>
                </div>
              </a>
            ))}
          </div>
        )}
      </main>
      <Pied />
    </>
  );
}
