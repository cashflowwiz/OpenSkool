// La page de vente publique, tirée des réglages de l'admin (onglet Page de vente) : le titre, la vidéo et les images,
// le créateur, le texte et la liste de l'offre ; à côté, la carte de l'espace avec ses chiffres, le prix et le bouton.
// Le paiement Whop, si un plan est noté, s'affiche sous le texte et le bouton y mène.
import CaisseWhop from '@/components/CaisseWhop';
import Galerie from '@/components/Galerie';
import Logo from '@/components/Logo';
import Pied from '@/components/Pied';
import { siteUrl, whopEssai } from '@/lib/config';
import { chiffresCommunaute } from '@/lib/communaute';
import { initiales } from '@/lib/format';
import { createur } from '@/lib/presentation';
import { lireVideo } from '@/lib/video';
import type { Marque, Vente as Reglages } from '@/lib/marque';

export default async function Vente({ v, m }: { v: Reglages; m: Marque }) {
  const [chiffres, c] = await Promise.all([v.montrerMembres ? chiffresCommunaute() : null, v.montrerCreateur ? createur() : null]);
  const video = lireVideo(v.video);
  const lien = v.planWhop ? '#paiement' : v.lien;
  return (
    <>
      <header className="nav nav-publique"><div className="nav-in"><Logo /><a className="btn sm nav-connexion" href="/connexion">Log in</a></div></header>
      <main className="vente presentation">
        <div className="vente-haut">
          <h1>{v.titre || m.nom}</h1>
          <Galerie video={video} images={v.images} titre={v.titre || m.nom} />
          {c ? (
            <p className="vente-createur">
              {c.photo_maj ? <img className="avatar sm photo" src={`/api/createur?v=${new Date(c.photo_maj).getTime()}`} alt="" /> : <span className="avatar sm">{initiales(c.nom, c.email)}</span>}
              <span>By <b>{c.nom}</b></span>
            </p>
          ) : null}
        </div>
        <aside className="carte vente-carte" id={v.planWhop ? undefined : 'paiement'}>
          {m.partage ? <img className="vente-couverture" src={`/api/marque/partage?v=${m.partage}`} alt="" /> : null}
          <div className="communaute-corps">
            <b>{m.nom}</b>
            {m.description ? <p className="vente-resume">{m.description}</p> : null}
            {chiffres && chiffres.membres > 0 ? (
              <div className="vente-chiffres">
                <div><b className="tnum">{chiffres.membres.toLocaleString('en-US')}</b><span>{chiffres.membres > 1 ? 'Members' : 'Member'}</span></div>
                {chiffres.enLigne > 0 ? <div><b className="tnum">{chiffres.enLigne.toLocaleString('en-US')}</b><span>Online</span></div> : null}
              </div>
            ) : null}
            {v.prix || v.mention ? <div>{v.prix ? <p className="prix tnum">{v.prix}</p> : null}{v.mention ? <p className="mention">{v.mention}</p> : null}</div> : null}
            {lien ? <a className="btn primaire lg plein" href={lien}>{v.bouton || 'Join'}</a> : null}
            {m.emailSupport ? <p className="question">Questions? <a href={`mailto:${m.emailSupport}`}>{m.emailSupport}</a></p> : null}
          </div>
        </aside>
        <div className="vente-texte">
          {v.accroche ? <p className="accroche">{v.accroche}</p> : null}
          {v.points.length ? (
            <ul className="inclus">
              {v.points.map((o, i) => <li key={i}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{o}</li>)}
            </ul>
          ) : null}
          {v.planWhop ? (
            <div id="paiement" className="carte pad">
              <p className="securise"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" /></svg>Secure checkout</p>
              <CaisseWhop plan={v.planWhop} retour={`${siteUrl()}/merci`} source={new URL(siteUrl()).hostname} essai={whopEssai()} />
            </div>
          ) : null}
        </div>
      </main>
      <Pied />
    </>
  );
}
