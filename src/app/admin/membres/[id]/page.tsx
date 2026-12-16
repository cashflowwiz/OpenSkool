import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q, one } from '@/lib/db';
import { dateCourte, ilYa, initiales } from '@/lib/format';
import { lireVideo, SUIVIS } from '@/lib/video';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';

export const metadata = { title: 'Member' };

interface Ligne {
  id: string; title: string; section: string | null; produit: string; pid: string; video_url: string | null;
  ouverte: Date | null; faite: Date | null; tranches: string | null; duree: number | null; vue_maj: Date | null;
}

// Ce qu'un membre a suivi : chaque leçon des formations qu'il a ouvertes, quand il l'a ouverte, s'il l'a terminée,
// et la part de sa vidéo qu'il a regardée.
export default async function AdminMembre({ params }: { params: Promise<{ id: string }> }) {
  const u = await exigerAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const m = await one<{ id: string; name: string | null; email: string; last_seen_at: Date | null; created_at: Date }>(
    `select u.id, u.name, u.email, u.created_at,
       greatest(u.last_seen_at, (select max(s.last_used_at) from sessions s where s.user_id = u.id), (select max(v.last_viewed_at) from lesson_views v where v.user_id = u.id)) as last_seen_at
     from users u where u.id = $1`, [id]);
  if (!m) notFound();
  const lignes = await q<Ligne>(
    `select l.id, l.title, s.title as section, p.title as produit, p.id as pid, l.video_url,
       v.last_viewed_at as ouverte, g.completed_at as faite, w.tranches, w.duree, w.updated_at as vue_maj
     from lessons l join products p on p.id = l.product_id left join sections s on s.id = l.section_id
       left join lesson_views v on v.lesson_id = l.id and v.user_id = $1
       left join progress g on g.lesson_id = l.id and g.user_id = $1
       left join video_vues w on w.lesson_id = l.id and w.user_id = $1
     where l.published and p.id in (
       select product_id from lesson_views where user_id = $1
       union select l2.product_id from progress g2 join lessons l2 on l2.id = g2.lesson_id where g2.user_id = $1)
     order by p.position, p.created_at, s.position nulls first, l.position, l.created_at`, [id]);

  const part = (t: string | null) => (t ? Math.round(([...t].filter((c) => c === '1').length / t.length) * 100) : 0);
  const ouvertes = lignes.filter((l) => l.ouverte).length;
  const faites = lignes.filter((l) => l.faite).length;
  const secondes = lignes.reduce((n, l) => n + (l.duree ? (part(l.tranches) / 100) * l.duree : 0), 0);
  const duree = secondes >= 3600 ? `${Math.floor(secondes / 3600)} h ${Math.round((secondes % 3600) / 60)} min` : secondes >= 60 ? `${Math.round(secondes / 60)} min` : `${Math.round(secondes)} s`;
  const produits = [...new Map(lignes.map((l) => [l.pid, l.produit])).entries()];

  return (
    <>
      <Nav u={u} actif="admin" />
      <main className="page" style={{ maxWidth: 980 }}>
        <Link href="/admin?onglet=abonnes" className="small muted">← Subscribers</Link>
        <div className="entete-membre">
          <span className="avatar lg">{initiales(m.name, m.email)}</span>
          <div><h1 className="titre-page">{m.name ?? m.email}</h1><p className="sous-titre">{m.email} · last seen {m.last_seen_at ? ilYa(m.last_seen_at) : 'never'}</p></div>
        </div>
        <div className="tuiles">
          <div className="carte tuile"><small>Lessons opened</small><b>{ouvertes}</b></div>
          <div className="carte tuile"><small>Lessons finished</small><b>{faites}</b></div>
          <div className="carte tuile"><small>Video watched</small><b>{duree}</b></div>
          <div className="carte tuile"><small>Member since</small><b>{dateCourte(m.created_at)}</b></div>
        </div>
        {produits.length === 0 ? <div className="carte vide" style={{ marginTop: 20 }}><b>No lesson opened yet</b></div> : produits.map(([pid, titre]) => (
          <section key={pid} style={{ marginTop: 24 }}>
            <h2 className="titre-membre">{titre}</h2>
            <div className="carte tableau-boite">
              <table className="tableau">
                <thead><tr><th>Lesson</th><th>Opened</th><th>Finished</th><th>Video watched</th></tr></thead>
                <tbody>
                  {lignes.filter((l) => l.pid === pid).map((l) => {
                    const v = lireVideo(l.video_url);
                    const pc = part(l.tranches);
                    return (
                      <tr key={l.id}>
                        <td><b>{l.title}</b>{l.section ? <small className="faint" style={{ display: 'block' }}>{l.section}</small> : null}</td>
                        <td className="small" style={{ whiteSpace: 'nowrap' }}>{l.ouverte ? ilYa(l.ouverte) : <span className="faint">Not yet</span>}</td>
                        <td className="small" style={{ whiteSpace: 'nowrap' }}>{l.faite ? dateCourte(l.faite) : <span className="faint">—</span>}</td>
                        <td style={{ minWidth: 180 }}>
                          {!v ? <span className="faint small">No video</span>
                            : !SUIVIS.includes(v.fournisseur) ? <span className="faint small">Not measured for this host</span>
                            : <span className="vue-video"><span className="vue-barre"><i style={{ width: `${pc}%` }} /></span><span className="small tnum">{pc}%</span></span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </main>
      <Pied />
    </>
  );
}
