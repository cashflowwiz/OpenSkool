import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { one } from '@/lib/db';
import { accesCommunaute, type Lieu } from '@/lib/communaute';
import { estAdmin } from '@/lib/config';
import { nomDuLien } from '@/lib/profil';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Avatar from '@/components/Avatar';
import { Externe } from '@/components/icones';
import { pointsDe, niveauDe, nomsNiveaux, libelleNiveau } from '@/lib/points';
import { peutEchanger } from '@/lib/messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProfilMembre({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await exigerUtilisateur(`/membres/${id}`);
  if (!UUID.test(id) || (id !== u.id && !(await accesCommunaute(u)))) notFound();
  const m = await one<{ id: string; name: string | null; email: string; photo_maj: Date | null; prenom: string | null; nom: string | null; liens: string[]; lieux: Lieu[] }>(
    `select id, name, email, photo_maj, prenom, nom, liens, lieux from users where id = $1`, [id]);
  if (!m) notFound();
  if (!Array.isArray(m.liens)) m.liens = [];
  if (!Array.isArray(m.lieux)) m.lieux = [];
  const nom = [m.prenom, m.nom].filter(Boolean).join(' ') || m.name || 'Membre';
  const [pts, noms, ecrire] = await Promise.all([pointsDe([m.id]), nomsNiveaux(),
    m.id !== u.id ? Promise.all([peutEchanger(u.id), peutEchanger(m.id)]).then(([a, b]) => a && b) : Promise.resolve(false)]);
  const points = pts.get(m.id) ?? 0;
  const niveau = niveauDe(points);

  return (
    <>
      <Nav u={u} actif="communaute" />
      <main className="page etroite">
        <Link href="/communaute" className="small muted">← Communauté</Link>
        <div className="carte pad profil-public" style={{ marginTop: 14 }}>
          <Avatar id={m.id} name={nom} email={m.email} photo_maj={m.photo_maj} admin={estAdmin(m.email)} grand niveau={niveau} />
          <div>
            <h1 className="titre-page">{nom}</h1>
            {estAdmin(m.email) ? <span className="badge violet" style={{ marginTop: 8 }}>Formateur</span> : null}
            <p className="sous-titre">{libelleNiveau(niveau, noms)} · {points} point{points > 1 ? 's' : ''}</p>
            {m.lieux.length ? <p className="sous-titre">{m.lieux.map((l) => [l.ville, l.pays].filter(Boolean).join(', ')).join(' · ')}</p> : null}
            {m.liens.length ? (
              <div className="ligne" style={{ marginTop: 14 }}>
                {m.liens.map((l) => <a key={l} href={l} className="btn sm" target="_blank" rel="noopener noreferrer nofollow ugc">{nomDuLien(l)} <Externe size={13} /></a>)}
              </div>
            ) : null}
            {ecrire ? <Link href={`/messages/${m.id}`} className="btn primaire sm" style={{ marginTop: 16 }}>Envoyer un message</Link> : null}
            {m.id === u.id ? <Link href="/compte" className="lien small" style={{ display: 'inline-block', marginTop: 16 }}>Modifier mon profil</Link> : null}
          </div>
        </div>
      </main>
      <Pied />
    </>
  );
}
