import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q, one } from '@/lib/db';
import Nav from '@/components/Nav';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { majLecon, supprimerLecon } from '../../actions';
import Pied from '@/components/Pied';

export const metadata = { title: 'Lesson' };
export const maxDuration = 300;

export default async function AdminLecon({ params }: { params: Promise<{ id: string }> }) {
  const u = await exigerAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const l = await one<{ id: string; title: string; slug: string; video_url: string | null; body_md: string; is_free_preview: boolean; published: boolean; section_id: string; product_id: string; ptitle: string; pslug: string }>(
    `select l.id, l.title, l.slug, l.video_url, l.body_md, l.is_free_preview, l.published, l.section_id, l.product_id, p.title as ptitle, p.slug as pslug
     from lessons l join products p on p.id = l.product_id where l.id = $1`, [id]);
  if (!l) notFound();
  const sections = await q<{ id: string; title: string }>(`select id, title from sections where product_id = $1 order by position, title`, [l.product_id]);

  return (
    <>
      <Nav u={u} actif="admin" />
      <main className="page" style={{ maxWidth: 860 }}>
        <Link href={`/admin/produits/${l.product_id}`} className="small muted">← {l.ptitle}</Link>
        <div className="entete-page" style={{ marginTop: 10 }}>
          <h1 className="titre-page">{l.title}</h1>
          <Link href={`/p/${l.pslug}/${l.slug}`} className="btn sm">Member view</Link>
        </div>
        <div className="carte pad">
          <FormAdmin action={majLecon}>
            <input type="hidden" name="id" value={l.id} />
            <div className="grille-2">
              <label className="champ"><span>Title</span><input className="input" name="title" required maxLength={160} defaultValue={l.title} /></label>
              <label className="champ">
                <span>Section</span>
                <select className="select" name="section" defaultValue={l.section_id}>{sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
              </label>
            </div>
            <label className="champ">
              <span>Video</span>
              <input className="input" name="video_url" defaultValue={l.video_url ?? ''} placeholder="https://vimeo.com/123456789 or https://youtu.be/…" />
              <small>The video&apos;s link: YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream, Mux, or an .mp4 file. To keep it private, restrict embedding to your space&apos;s domain where your host allows it (Vimeo: “Hide from Vimeo”).</small>
            </label>
            <label className="champ">
              <span>Text below the video</span>
              <textarea className="textarea code" name="body_md" defaultValue={l.body_md} placeholder={'## Key takeaways\n\n- Point one\n- Point two\n\n[Download the slides](https://…)'} />
              <small>Markdown formatting: ## heading, **bold**, - list, [text](link), tables. With at least two “# ” headings, each part gets its own tab. A question that unfolds: “+++ The question”, the answer below, then “+++” alone.</small>
            </label>
            <label className="champ"><span>URL</span><input className="input" name="slug" maxLength={80} defaultValue={l.slug} pattern="[a-z0-9-]+" /><small>/p/{l.pslug}/{l.slug}</small></label>
            <label className="case"><input type="checkbox" name="is_free_preview" defaultChecked={l.is_free_preview} /><span>Free preview: visible to members who don&apos;t have the course</span></label>
            <label className="case"><input type="checkbox" name="published" defaultChecked={l.published} /><span>Published</span></label>
            {!l.published ? (
              <>
                <label className="case"><input type="checkbox" name="prevenir" defaultChecked /><span>When published, notify the course&apos;s members in the app</span></label>
                <label className="case"><input type="checkbox" name="email" /><span>… and by email</span></label>
              </>
            ) : null}
          </FormAdmin>
        </div>
        <details className="carte pad" style={{ marginTop: 40 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>Delete this lesson</summary>
          <form action={supprimerLecon} className="form" style={{ marginTop: 14 }}>
            <input type="hidden" name="id" value={l.id} />
            <p className="small muted">Also deletes its comments and member progress on this lesson.</p>
            <label className="champ"><span>Type DELETE to confirm</span><input className="input" name="confirmation" required pattern="DELETE" autoComplete="off" /></label>
            <div><BoutonEnvoi className="btn danger">Delete permanently</BoutonEnvoi></div>
          </form>
        </details>
      </main>
      <Pied />
    </>
  );
}
