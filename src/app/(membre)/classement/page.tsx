// Le classement, comme chez Skool : son niveau et ce qui manque pour le suivant, la part des membres à chaque niveau,
// puis les meilleurs membres sur 7 jours, 30 jours et depuis le début. Un pouce reçu d'un autre membre = un point.
import Link from 'next/link';
import { exigerUtilisateur } from '@/lib/auth';
import { accesCommunaute } from '@/lib/communaute';
import { classement, repartition, pointsDe, niveauDe, avantNiveauSuivant, nomsNiveaux, libelleNiveau, NIVEAU_MAX, type Classe } from '@/lib/points';
import { pourcent } from '@/lib/format';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Avatar from '@/components/Avatar';

export const metadata = { title: 'Classement' };
const nomDe = (c: { name: string | null; prenom: string | null }) => c.name || c.prenom || 'Membre';

function Tableau({ titre, liste, total }: { titre: string; liste: Classe[]; total?: boolean }) {
  return (
    <section className="carte pad classement-col">
      <h2 className="classement-titre">{titre}</h2>
      {liste.length === 0 ? <p className="small muted">Personne n&apos;a encore reçu de pouce sur cette période.</p> : (
        <ol className="classement-liste">
          {liste.map((c, i) => (
            <li key={c.id}>
              <span className="classement-rang">{i + 1}</span>
              <Link href={`/membres/${c.id}`} className="classement-nom">
                <Avatar id={c.id} name={nomDe(c)} email={c.email} photo_maj={c.photo_maj} petit niveau={niveauDe(Number(c.total))} />
                <span>{nomDe(c)}</span>
              </Link>
              <span className="classement-points">{total ? '' : '+'}{c.points}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default async function Classement() {
  const u = await exigerUtilisateur('/classement');
  if (!(await accesCommunaute(u))) {
    return (<><Nav u={u} actif="classement" /><main className="page"><div className="carte vide"><b>Réservé aux membres</b>Le classement s&apos;ouvre avec votre accès à une formation.</div></main><Pied /></>);
  }
  const [sept, trente, tout, parts, mesPoints, noms] = await Promise.all([
    classement(7), classement(30), classement(null), repartition(), pointsDe([u.id]), nomsNiveaux(),
  ]);
  const points = mesPoints.get(u.id) ?? 0;
  const niveau = niveauDe(points);
  const manque = avantNiveauSuivant(points);

  return (
    <>
      <Nav u={u} actif="classement" />
      <main className="page">
        <div className="classement">
          <section className="carte pad classement-moi">
            <div className="classement-profil">
              <Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} admin={u.admin} grand niveau={niveau} />
              <b className="classement-moi-nom">{u.name || u.prenom || 'Vous'}</b>
              <span className="classement-moi-niveau">{libelleNiveau(niveau, noms)}</span>
              <span className="small muted">{manque === null ? `${points} points, le plus haut niveau` : `${manque} point${manque > 1 ? 's' : ''} pour passer au niveau ${niveau + 1}`}</span>
            </div>
            <ul className="classement-niveaux">
              {Array.from({ length: NIVEAU_MAX }, (_, i) => i + 1).map((n) => (
                <li key={n} className={n <= niveau ? 'atteint' : undefined}>
                  <span className="classement-pastille">{n}</span>
                  <span><b>{libelleNiveau(n, noms)}</b><span className="small faint">{pourcent(parts[n - 1] ?? 0)} des membres</span></span>
                </li>
              ))}
            </ul>
          </section>
          <div className="classement-cols">
            <Tableau titre="7 derniers jours" liste={sept} />
            <Tableau titre="30 derniers jours" liste={trente} />
            <Tableau titre="Depuis le début" liste={tout} total />
          </div>
        </div>
      </main>
      <Pied />
    </>
  );
}
