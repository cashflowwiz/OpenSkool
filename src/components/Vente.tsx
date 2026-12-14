// La page de vente publique, tirée des réglages de l'admin (onglet Page de vente) : titre, accroche, liste de l'offre,
// prix, puis le paiement Whop intégré (si un plan est noté) ou un bouton vers le lien de paiement.
import CaisseWhop from '@/components/CaisseWhop';
import Logo from '@/components/Logo';
import { siteUrl } from '@/lib/config';
import type { Marque, Vente as Reglages } from '@/lib/marque';

export default function Vente({ v, m }: { v: Reglages; m: Marque }) {
  return (
    <main className="vente">
      <div className="carte billet">
        <div className="billet-tete">
          <Logo />
          <h1>{v.titre || m.nom}</h1>
        </div>
        <div className="billet-corps">
          {v.accroche ? <p className="accroche">{v.accroche}</p> : null}
          {v.points.length ? (
            <ul className="inclus">
              {v.points.map((o, i) => <li key={i}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{o}</li>)}
            </ul>
          ) : null}
          {v.prix ? <p className="prix tnum">{v.prix}</p> : null}
          {v.mention ? <p className="mention">{v.mention}</p> : null}
          {v.planWhop ? (
            <div id="paiement">
              <p className="securise"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" /></svg>Paiement sécurisé</p>
              <CaisseWhop plan={v.planWhop} retour={`${siteUrl()}/merci`} source={new URL(siteUrl()).hostname} />
            </div>
          ) : v.lien ? (
            <div className="agir" id="paiement"><a className="btn primaire" href={v.lien}>{v.bouton || 'Rejoindre'}</a></div>
          ) : null}
          {m.emailSupport ? <p className="question">Une question : <a href={`mailto:${m.emailSupport}`}>{m.emailSupport}</a></p> : null}
        </div>
      </div>
    </main>
  );
}
