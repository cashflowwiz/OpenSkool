import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { q, one } from '@/lib/db';
import { ctasActifs, leconPourMembre, ouvrable, produitParSlug, programme } from '@/lib/contenu';
import { lireVideo } from '@/lib/video';
import { markdownVersHtml, parties } from '@/lib/markdown';
import { ilYa, initiales } from '@/lib/format';
import { estAdmin } from '@/lib/config';
import Nav from '@/components/Nav';
import NavOnglets from '@/components/NavOnglets';
import Programme from '@/components/Programme';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormCommentaire from '@/components/FormCommentaire';
import { Cadenas, Coche, Gauche, Droite, PouceHaut, PouceBas, Liste } from '@/components/icones';
import { marquerLecon, voterLecon, voterCommentaire, supprimerCommentaire } from '@/app/actions';
import Pied from '@/components/Pied';
import Avatar from '@/components/Avatar';
import Confirmer from '@/components/Confirmer';
import LecteurVideo from '@/components/LecteurVideo';

interface Commentaire {
  id: string; parent_id: string | null; body: string; created_at: Date; user_id: string;
  name: string | null; email: string; photo_maj: Date | null; votes: number; mon_vote: boolean;
}

export async function generateMetadata({ params }: { params: Promise<{ produit: string; lecon: string }> }) {
  const { produit, lecon } = await params;
  const l = await one<{ title: string }>(
    `select l.title from lessons l join products p on p.id = l.product_id where p.slug = $1 and l.slug = $2 and l.published and p.published`, [produit, lecon]);
  return { title: l?.title ?? 'Lesson' };
}

export default async function PageLecon({ params, searchParams }: { params: Promise<{ produit: string; lecon: string }>; searchParams: Promise<{ onglet?: string }> }) {
  const { produit: slugProduit, lecon: slugLecon } = await params;
  const { onglet } = await searchParams;
  const u = await exigerUtilisateur(`/p/${slugProduit}/${slugLecon}`);
  const p = await produitParSlug(slugProduit, u);
  if (!p) notFound();
  const l = await leconPourMembre(p.id, slugLecon, p.acces);
  if (!l) notFound();
  const sections = await programme(p.id, u);
  const toutes = sections.flatMap((s) => s.lecons).filter((x) => ouvrable(x, u));
  const i = toutes.findIndex((x) => x.slug === slugLecon);
  if (i < 0) notFound();
  const courante = toutes[i];
  const precedente = toutes[i - 1];
  const suivante = toutes[i + 1];
  const faites = toutes.filter((x) => x.faite).length;
  const pct = toutes.length ? Math.round((faites / toutes.length) * 100) : 0;
  const ctas = await ctasActifs();

  if (l.lecon) {
    await q(`insert into lesson_views (user_id, lesson_id, product_id) values ($1,$2,$3)
             on conflict (user_id, lesson_id) do update set last_viewed_at = now()`, [u.id, l.id, p.id]);
  }

  const [vote] = await q<{ value: number }>(`select value from lesson_votes where user_id = $1 and lesson_id = $2`, [u.id, l.id]);
  const commentaires = p.acces || u.admin ? await q<Commentaire>(
    `select c.id, c.parent_id, c.body, c.created_at, c.user_id, u.name, u.email, u.photo_maj,
       (select count(*)::int from comment_votes v where v.comment_id = c.id) as votes,
       exists (select 1 from comment_votes v where v.comment_id = c.id and v.user_id = $2) as mon_vote
     from comments c join users u on u.id = c.user_id
     where c.lesson_id = $1 and c.deleted_at is null and c.hidden_at is null
     order by c.created_at`, [l.id, u.id]) : [];
  const tetes = commentaires.filter((c) => !c.parent_id).sort((a, b) => Number(b.votes) - Number(a.votes) || +new Date(b.created_at) - +new Date(a.created_at));
  const reponses = (id: string) => commentaires.filter((c) => c.parent_id === id);

  const video = l.lecon ? lireVideo(l.lecon.video_url) : null;
  // Un texte en plusieurs parties (titres « # ») : un onglet par partie. Sinon, un seul onglet de notes.
  const corps = l.lecon?.body_md?.trim() ? l.lecon.body_md : '';
  const decoupe = parties(corps);
  const notes = decoupe.length ? decoupe : corps ? [{ cle: 'notes', titre: 'Lesson notes', texte: corps }] : [];
  const note = onglet === 'commentaires' ? undefined : notes.find((x) => x.cle === onglet) ?? notes[0];
  const texte = note ? markdownVersHtml(note.texte) : '';
  const ongletActif = note?.cle ?? 'commentaires';
  const chemin = `/p/${p.slug}/${slugLecon}`;

  const nomAffiche = (c: Commentaire) => (estAdmin(c.email) ? (c.name || 'Creator') : (c.name?.trim() || 'Member'));

  const UnCommentaire = ({ c, petit }: { c: Commentaire; petit?: boolean }) => {
    const formateur = estAdmin(c.email);
    return (
      <div className="commentaire">
        <Link href={`/membres/${c.user_id}`}><Avatar id={c.user_id} name={c.name ?? (formateur ? 'C' : 'M')} email={c.email} photo_maj={c.photo_maj} petit={petit} admin={formateur} /></Link>
        <div>
          <div className="tete">
            <b>{nomAffiche(c)}</b>
            {formateur ? <span className="badge violet">Creator</span> : null}
            <span className="faint small">{ilYa(c.created_at)}</span>
          </div>
          <p className="texte">{c.body}</p>
          <div className="outils">
            <form action={voterCommentaire}>
              <input type="hidden" name="comment" value={c.id} />
              <button type="submit" aria-pressed={c.mon_vote} aria-label="Helpful"><PouceHaut size={14} />{Number(c.votes) > 0 ? c.votes : ''}</button>
            </form>
            {!petit && p.acces ? (
              <details>
                <summary>Reply</summary>
                <div style={{ marginTop: 8 }}><FormCommentaire lessonId={l.id} parentId={c.id} placeholder="Your reply" compact /></div>
              </details>
            ) : null}
            {c.user_id === u.id || u.admin ? (
              <Confirmer action={supprimerCommentaire} champs={{ comment: c.id }} question="Delete this comment?" />
            ) : null}
          </div>
          {!petit && reponses(c.id).length ? (
            <div className="reponses">{reponses(c.id).map((r) => <UnCommentaire key={r.id} c={r} petit />)}</div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <>
      <Nav u={u} actif="formations" />
      <div className="lecon-page">
        <aside className="cote">
          <Link href={`/p/${p.slug}`} className="retour"><Gauche size={15} /> {p.title}</Link>
          {p.acces ? (
            <div className="progression" style={{ marginTop: 12 }}>
              <div className={`barre${pct === 100 ? ' vert' : ''}`}><i style={{ width: `${pct}%` }} /></div>
              <div className="barre-legende"><span>{faites} / {toutes.length} completed</span><span>{pct} %</span></div>
            </div>
          ) : null}
          <Programme sections={sections} slugProduit={p.slug} courante={slugLecon} acces={p.acces} admin={u.admin} />
          {ctas.length ? (
            <div className="encarts">
              {ctas.map((c) => (
                <div key={c.id} className="carte encart">
                  <h4>{c.title}</h4>
                  {c.body ? <p>{c.body}</p> : null}
                  <a href={c.url} className="btn primaire sm" target="_blank" rel="noopener noreferrer">{c.button_label}</a>
                </div>
              ))}
            </div>
          ) : null}
        </aside>

        <main className="principal">
          <details className="carte programme-mobile">
            <summary><span className="ligne"><Liste size={16} /> Program</span><span className="faint small">{p.acces ? `${faites} / ${toutes.length}` : ''}</span></summary>
            <Programme sections={sections} slugProduit={p.slug} courante={slugLecon} acces={p.acces} admin={u.admin} />
          </details>

          <div className="contenu">
            {l.verrouillee ? (
              <div className="verrou" style={{ marginTop: 12 }}>
                <div className="decor" />
                <div className="panneau">
                  <div>
                    <div className="rond"><Cadenas size={24} /></div>
                    <b>This lesson is part of {p.title}</b>
                    <p>Unlock the course to access all its lessons, resources and discussions.</p>
                    {p.buy_url ? <a href={p.buy_url} className="btn primaire lg" target="_blank" rel="noopener noreferrer">Unlock the course</a> : null}
                  </div>
                </div>
              </div>
            ) : video ? (
              <div className="video" style={{ marginTop: 12 }}>
                <LecteurVideo video={video} titre={l.titre} lecon={l.id} />
              </div>
            ) : null}

            <div className="bloc-texte">
              <div className="lecon-titre">
                <h1>{l.titre}</h1>
              </div>
              {!courante.published ? <span className="badge">Coming soon: visible to admins only</span> : null}

              {l.verrouillee ? (
                <div className="texte-flou" aria-hidden="true">
                  <i style={{ width: '92%' }} /><i style={{ width: '84%' }} /><i style={{ width: '88%' }} /><i style={{ width: '60%' }} />
                </div>
              ) : (
                <>
                  <div className="barre-actions">
                    {/* Un seul bouton : « Terminer et continuer » quand une leçon suit, « Marquer comme
                        terminée » sur la dernière, « Terminée » ensuite (un clic l'annule). */}
                    <form action={marquerLecon}>
                      <input type="hidden" name="lesson" value={l.id} />
                      <input type="hidden" name="fait" value={courante.faite ? '0' : '1'} />
                      {!courante.faite && suivante ? <input type="hidden" name="suite" value={`/p/${p.slug}/${suivante.slug}`} /> : null}
                      {courante.faite
                        ? <BoutonEnvoi className="btn fait" title="Click to undo"><Coche size={15} /> Completed</BoutonEnvoi>
                        : suivante
                          ? <BoutonEnvoi className="btn primaire">Complete and continue <Droite size={15} /></BoutonEnvoi>
                          : <BoutonEnvoi className="btn primaire"><Coche size={15} /> Mark as complete</BoutonEnvoi>}
                    </form>
                    <span className="espace" />
                    <div className="pouces" role="group" aria-label="Rate this lesson">
                      <form action={voterLecon}>
                        <input type="hidden" name="lesson" value={l.id} />
                        <input type="hidden" name="valeur" value="1" />
                        <button type="submit" aria-pressed={Number(vote?.value) === 1} aria-label="I liked it"><PouceHaut size={16} /></button>
                      </form>
                      <form action={voterLecon}>
                        <input type="hidden" name="lesson" value={l.id} />
                        <input type="hidden" name="valeur" value="-1" />
                        <button type="submit" aria-pressed={Number(vote?.value) === -1} aria-label="I didn't like it"><PouceBas size={16} /></button>
                      </form>
                    </div>
                  </div>

                  <NavOnglets actif={ongletActif} style={{ marginBottom: 18 }}>
                    {notes.map((n, k) => <Link key={n.cle} href={k ? `${chemin}?onglet=${n.cle}` : chemin} scroll={false} role="tab" aria-selected={ongletActif === n.cle}>{n.titre}</Link>)}
                    <Link href={`${chemin}?onglet=commentaires`} scroll={false} role="tab" aria-selected={ongletActif === 'commentaires'}>
                      Comments{commentaires.length ? <span className="compte">{commentaires.length}</span> : null}
                    </Link>
                  </NavOnglets>

                  {note ? (
                    <div className="prose" dangerouslySetInnerHTML={{ __html: texte }} />
                  ) : p.acces ? (
                    <div>
                      <FormCommentaire lessonId={l.id} />
                      {tetes.length ? (
                        <div className="commentaires">{tetes.map((c) => <UnCommentaire key={c.id} c={c} />)}</div>
                      ) : (
                        <p className="faint small" style={{ padding: '8px 0' }}>No comments yet.</p>
                      )}
                    </div>
                  ) : (
                    <p className="muted">Comments are for course members only.</p>
                  )}
                </>
              )}

              <nav className="suite-precedente" aria-label="Lesson navigation">
                {precedente ? (
                  <Link href={`/p/${p.slug}/${precedente.slug}`} className="carte"><small>← Previous</small><b>{precedente.title}</b></Link>
                ) : <span />}
                {suivante ? (
                  <Link href={`/p/${p.slug}/${suivante.slug}`} className="carte suivante"><small>Next →</small><b>{suivante.title}</b></Link>
                ) : null}
              </nav>
            </div>
          </div>
        </main>
      </div>
      {/* Hors de la grille : dedans, la colonne du programme, collée en haut de l'écran, passait par-dessus. */}
      <Pied />
    </>
  );
}
