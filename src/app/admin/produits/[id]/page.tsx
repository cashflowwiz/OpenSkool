import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q, one } from '@/lib/db';
import { studioOuvert } from '@/lib/outils';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { Coche, PouceHaut, PouceBas, Bulle } from '@/components/icones';
import { majProduit, supprimerProduit, creerSection, renommerSection, supprimerSection, deplacerSection, creerLecon, deplacerLecon } from '../../actions';
import ChampImage from '@/components/ChampImage';
import Retour from '@/components/Retour';

export const metadata = { title: 'Course' };
export const maxDuration = 300;

export default async function AdminProduit({ params }: { params: Promise<{ id: string }> }) {
  await exigerAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await one<{ id: string; title: string; slug: string; description: string; cover_url: string | null; payment_ref: string | null; buy_url: string | null; published: boolean }>(
    `select id, title, slug, description, cover_url, payment_ref, buy_url, published from products where id = $1`, [id]);
  if (!p) notFound();
  const sections = await q<{ id: string; title: string }>(`select id, title from sections where product_id = $1 order by position, title`, [id]);
  const lecons = await q<{ id: string; section_id: string; title: string; published: boolean; is_free_preview: boolean; video_url: string | null; haut: number; bas: number; faites: number; commentaires: number }>(
    `select l.id, l.section_id, l.title, l.published, l.is_free_preview, l.video_url,
       (select count(*)::int from lesson_votes v where v.lesson_id = l.id and v.value = 1) as haut,
       (select count(*)::int from lesson_votes v where v.lesson_id = l.id and v.value = -1) as bas,
       (select count(*)::int from progress g where g.lesson_id = l.id) as faites,
       (select count(*)::int from comments c where c.lesson_id = l.id and c.deleted_at is null) as commentaires
     from lessons l where l.product_id = $1 order by l.position, l.created_at`, [id]);

  return (
    <>
      <main className="page studio" style={{ maxWidth: 980 }}>
        <Retour href="/admin?onglet=contenu">Courses</Retour>
        <div className="entete-page" style={{ marginTop: 10 }}>
          <h1 className="titre-page">{p.title}</h1>
          <Link href={`/p/${p.slug}`} className="btn sm">Member view</Link>
        </div>

        <div className="carte pad" style={{ marginBottom: 28 }}>
          <FormAdmin action={majProduit}>
            <input type="hidden" name="id" value={p.id} />
            <div className="grille-2">
              <label className="champ"><span>Title</span><input className="input" name="title" required maxLength={120} defaultValue={p.title} /></label>
              <label className="champ"><span>URL</span><input className="input" name="slug" maxLength={60} defaultValue={p.slug} pattern="[a-z0-9-]+" /><small>/p/{p.slug}</small></label>
            </div>
            <label className="champ"><span>Description</span><textarea className="textarea" name="description" maxLength={600} defaultValue={p.description} /></label>
            <ChampImage nom="cover_url" label="Cover image" valeur={p.cover_url} />
            <div className="grille-2">
              <label className="champ">
                <span>Payment provider ID</span>
                <input className="input" name="payment_ref" defaultValue={p.payment_ref ?? ''} placeholder="prod_…" />
                <small>Whop: prod_… or plan_…; Stripe: prod_… or price_…. This is what unlocks access after a payment.{p.payment_ref ? ' If you change it, members who paid with this one lose access.' : ''}</small>
              </label>
              <label className="champ">
                <span>Checkout link</span>
                <input className="input" name="buy_url" defaultValue={p.buy_url ?? ''} placeholder="https://…" />
                <small>Where the “Unlock” button takes members who don&apos;t have this course.</small>
              </label>
            </div>
            <label className="case"><input type="checkbox" name="published" defaultChecked={p.published} /><span>Published (visible to members, locked for those who don&apos;t have it)</span></label>
            {!p.published ? (
              <>
                <label className="case"><input type="checkbox" name="prevenir" /><span>When published, notify all members in the app</span></label>
                <label className="case"><input type="checkbox" name="email" /><span>… and by email</span></label>
              </>
            ) : null}
          </FormAdmin>
        </div>

        <h2 style={{ font: '650 19px/1.3 var(--font-display)', marginBottom: 14 }}>Curriculum</h2>
        {sections.map((s, i) => {
          const ls = lecons.filter((l) => l.section_id === s.id);
          return (
            <div key={s.id} className="carte bloc-section">
              <div className="entete">
                <form action={renommerSection} className="ligne" style={{ flex: 1 }}>
                  <input type="hidden" name="id" value={s.id} />
                  <input className="input" name="title" defaultValue={s.title} required maxLength={120} style={{ flex: 1, minWidth: 180, fontWeight: 600 }} aria-label="Section title" />
                  <BoutonEnvoi className="btn sm">Rename</BoutonEnvoi>
                </form>
                <form action={deplacerSection} className="fleches">
                  <input type="hidden" name="id" value={s.id} />
                  <button name="sens" value="haut" disabled={i === 0} aria-label="Move section up">↑</button>
                  <button name="sens" value="bas" disabled={i === sections.length - 1} aria-label="Move section down">↓</button>
                </form>
                {ls.length === 0 ? (
                  <form action={supprimerSection}><input type="hidden" name="id" value={s.id} /><BoutonEnvoi className="btn danger sm">Delete</BoutonEnvoi></form>
                ) : null}
              </div>
              {ls.map((l, j) => (
                <div key={l.id} className="lecon-admin">
                  <form action={deplacerLecon} className="fleches">
                    <input type="hidden" name="id" value={l.id} />
                    <button name="sens" value="haut" disabled={j === 0} aria-label="Move lesson up">↑</button>
                    <button name="sens" value="bas" disabled={j === ls.length - 1} aria-label="Move lesson down">↓</button>
                  </form>
                  <Link href={`/admin/lecons/${l.id}`} className="t lien">{l.title}</Link>
                  <span className="faint small ligne" style={{ gap: 10 }}><span className="ligne" style={{ gap: 3 }}><Coche size={13} />{l.faites}</span><span className="ligne" style={{ gap: 3 }}><PouceHaut size={13} />{l.haut}</span><span className="ligne" style={{ gap: 3 }}><PouceBas size={13} />{l.bas}</span><span className="ligne" style={{ gap: 3 }}><Bulle size={13} />{l.commentaires}</span></span>
                  {!l.video_url ? <span className="badge">No video</span> : null}
                  {l.is_free_preview ? <span className="badge violet">Free preview</span> : null}
                  <span className={`badge ${l.published ? 'vert' : 'orange'}`}>{l.published ? 'Published' : 'Coming soon'}</span>
                </div>
              ))}
              <form action={creerLecon} className="ligne" style={{ paddingTop: 10, borderTop: ls.length ? '.5px solid var(--sep)' : undefined }}>
                <input type="hidden" name="section" value={s.id} />
                <input className="input" name="title" required maxLength={160} placeholder="New lesson title" style={{ flex: 1, minWidth: 200, height: 36 }} />
                <BoutonEnvoi className="btn sm">Add lesson</BoutonEnvoi>
              </form>
            </div>
          );
        })}
        <form action={creerSection} className="ligne" style={{ marginTop: 14 }}>
          <input type="hidden" name="product" value={p.id} />
          <input className="input" name="title" required maxLength={120} placeholder="New section title" style={{ maxWidth: 360 }} />
          <BoutonEnvoi className="btn">Add section</BoutonEnvoi>
        </form>

        <details className="carte pad" style={{ marginTop: 40 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>Delete this course</summary>
          <form action={supprimerProduit} className="form" style={{ marginTop: 14 }}>
            <input type="hidden" name="id" value={p.id} />
            <p className="small muted">Deletes its sections, lessons, their comments and member progress. It doesn’t stop subscriptions: end them first {(await studioOuvert()) ? <>in <Link className="lien" href="/studio/ventes?onglet=subscriptions">Sales</Link></> : 'with your payment provider'}, or people keep paying for a course they no longer have.</p>
            <label className="champ"><span>Type DELETE to confirm</span><input className="input" name="confirmation" required pattern="DELETE" autoComplete="off" /></label>
            <div><BoutonEnvoi className="btn danger">Delete permanently</BoutonEnvoi></div>
          </form>
        </details>
      </main>
    </>
  );
}
