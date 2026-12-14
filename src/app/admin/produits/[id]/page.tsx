import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q, one } from '@/lib/db';
import Nav from '@/components/Nav';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { Coche, PouceHaut, PouceBas, Bulle } from '@/components/icones';
import { majProduit, supprimerProduit, creerSection, renommerSection, supprimerSection, deplacerSection, creerLecon, deplacerLecon } from '../../actions';
import Pied from '@/components/Pied';
import ChampImage from '@/components/ChampImage';

export const metadata = { title: 'Produit' };
export const maxDuration = 300;

export default async function AdminProduit({ params }: { params: Promise<{ id: string }> }) {
  const u = await exigerAdmin();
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
      <Nav u={u} actif="admin" />
      <main className="page" style={{ maxWidth: 980 }}>
        <Link href="/admin?onglet=contenu" className="small muted">← Contenu</Link>
        <div className="entete-page" style={{ marginTop: 10 }}>
          <h1 className="titre-page">{p.title}</h1>
          <Link href={`/p/${p.slug}`} className="btn sm">Voir comme un membre</Link>
        </div>

        <div className="carte pad" style={{ marginBottom: 28 }}>
          <FormAdmin action={majProduit}>
            <input type="hidden" name="id" value={p.id} />
            <div className="grille-2">
              <label className="champ"><span>Titre</span><input className="input" name="title" required maxLength={120} defaultValue={p.title} /></label>
              <label className="champ"><span>Adresse</span><input className="input" name="slug" maxLength={60} defaultValue={p.slug} pattern="[a-z0-9-]+" /><small>/p/{p.slug}</small></label>
            </div>
            <label className="champ"><span>Description</span><textarea className="textarea" name="description" maxLength={600} defaultValue={p.description} /></label>
            <ChampImage nom="cover_url" label="Image de couverture" valeur={p.cover_url} />
            <div className="grille-2">
              <label className="champ">
                <span>Identifiant chez le moyen de paiement</span>
                <input className="input" name="payment_ref" defaultValue={p.payment_ref ?? ''} placeholder="prod_…" />
                <small>Whop : prod_… ou plan_… ; Stripe : prod_… ou price_…. C&apos;est lui qui ouvre l&apos;accès après un paiement.</small>
              </label>
              <label className="champ">
                <span>Lien d&apos;achat</span>
                <input className="input" name="buy_url" defaultValue={p.buy_url ?? ''} placeholder="https://…" />
                <small>Le bouton « Débloquer » des membres qui ne l&apos;ont pas.</small>
              </label>
            </div>
            <label className="case"><input type="checkbox" name="published" defaultChecked={p.published} /><span>En ligne (visible des membres, verrouillé pour ceux qui ne l&apos;ont pas)</span></label>
            {!p.published ? (
              <>
                <label className="case"><input type="checkbox" name="prevenir" /><span>À la mise en ligne, prévenir tous les membres dans l&apos;espace</span></label>
                <label className="case"><input type="checkbox" name="email" /><span>… et par e-mail</span></label>
              </>
            ) : null}
          </FormAdmin>
        </div>

        <h2 style={{ font: '650 19px/1.3 var(--font-display)', marginBottom: 14 }}>Programme</h2>
        {sections.map((s, i) => {
          const ls = lecons.filter((l) => l.section_id === s.id);
          return (
            <div key={s.id} className="carte bloc-section">
              <div className="entete">
                <form action={renommerSection} className="ligne" style={{ flex: 1 }}>
                  <input type="hidden" name="id" value={s.id} />
                  <input className="input" name="title" defaultValue={s.title} required maxLength={120} style={{ flex: 1, minWidth: 180, fontWeight: 600 }} aria-label="Titre de la section" />
                  <BoutonEnvoi className="btn sm">Renommer</BoutonEnvoi>
                </form>
                <form action={deplacerSection} className="fleches">
                  <input type="hidden" name="id" value={s.id} />
                  <button name="sens" value="haut" disabled={i === 0} aria-label="Monter la section">↑</button>
                  <button name="sens" value="bas" disabled={i === sections.length - 1} aria-label="Descendre la section">↓</button>
                </form>
                {ls.length === 0 ? (
                  <form action={supprimerSection}><input type="hidden" name="id" value={s.id} /><BoutonEnvoi className="btn danger sm">Supprimer</BoutonEnvoi></form>
                ) : null}
              </div>
              {ls.map((l, j) => (
                <div key={l.id} className="lecon-admin">
                  <form action={deplacerLecon} className="fleches">
                    <input type="hidden" name="id" value={l.id} />
                    <button name="sens" value="haut" disabled={j === 0} aria-label="Monter la leçon">↑</button>
                    <button name="sens" value="bas" disabled={j === ls.length - 1} aria-label="Descendre la leçon">↓</button>
                  </form>
                  <Link href={`/admin/lecons/${l.id}`} className="t lien">{l.title}</Link>
                  <span className="faint small ligne" style={{ gap: 10 }}><span className="ligne" style={{ gap: 3 }}><Coche size={13} />{l.faites}</span><span className="ligne" style={{ gap: 3 }}><PouceHaut size={13} />{l.haut}</span><span className="ligne" style={{ gap: 3 }}><PouceBas size={13} />{l.bas}</span><span className="ligne" style={{ gap: 3 }}><Bulle size={13} />{l.commentaires}</span></span>
                  {!l.video_url ? <span className="badge">Sans vidéo</span> : null}
                  {l.is_free_preview ? <span className="badge violet">Offerte</span> : null}
                  <span className={`badge ${l.published ? 'vert' : 'orange'}`}>{l.published ? 'Publiée' : 'À venir'}</span>
                </div>
              ))}
              <form action={creerLecon} className="ligne" style={{ paddingTop: 10, borderTop: ls.length ? '.5px solid var(--sep)' : undefined }}>
                <input type="hidden" name="section" value={s.id} />
                <input className="input" name="title" required maxLength={160} placeholder="Titre d'une nouvelle leçon" style={{ flex: 1, minWidth: 200, height: 36 }} />
                <BoutonEnvoi className="btn sm">Ajouter la leçon</BoutonEnvoi>
              </form>
            </div>
          );
        })}
        <form action={creerSection} className="ligne" style={{ marginTop: 14 }}>
          <input type="hidden" name="product" value={p.id} />
          <input className="input" name="title" required maxLength={120} placeholder="Titre d'une nouvelle section" style={{ maxWidth: 360 }} />
          <BoutonEnvoi className="btn">Ajouter la section</BoutonEnvoi>
        </form>

        <details className="carte pad" style={{ marginTop: 40 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>Supprimer ce produit</summary>
          <form action={supprimerProduit} className="form" style={{ marginTop: 14 }}>
            <input type="hidden" name="id" value={p.id} />
            <p className="small muted">Supprime ses sections, ses leçons, leurs commentaires et la progression des membres. Les paiements restent chez le moyen de paiement.</p>
            <label className="champ"><span>Tapez SUPPRIMER pour confirmer</span><input className="input" name="confirmation" required pattern="SUPPRIMER" autoComplete="off" /></label>
            <div><BoutonEnvoi className="btn danger">Supprimer définitivement</BoutonEnvoi></div>
          </form>
        </details>
      </main>
      <Pied />
    </>
  );
}
