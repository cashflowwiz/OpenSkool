// Une publication de la Communauté, à la manière de Skool : la publication, puis ses commentaires en bulles dans la
// même carte, et le champ pour commenter en bas.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { accesCommunaute, discussion } from '@/lib/communaute';
import { estAdmin } from '@/lib/config';
import { ilYa } from '@/lib/format';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Avatar from '@/components/Avatar';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { FormReponse } from '@/components/FormDiscussion';
import { Bulle, Epingle, Fichier, PouceHaut } from '@/components/icones';
import { voter, supprimer, epingler, moderer, voterSondage } from '../actions';
import TexteLiens from '@/components/TexteLiens';
import { lireVideo } from '@/lib/video';
import { niveauxDe } from '@/lib/points';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PageDiscussion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await exigerUtilisateur(`/communaute/${id}`);
  if (!UUID.test(id) || !(await accesCommunaute(u))) notFound();
  const r = await discussion(u, id);
  if (!r) notFound();
  const { d, reponses, pieces, sondage } = r;
  const niveaux = await niveauxDe([d.user_id, ...reponses.map((x) => x.user_id)]);
  const video = lireVideo(d.video_url);
  const images = pieces.filter((p) => p.type.startsWith('image/'));
  const fichiers = pieces.filter((p) => !p.type.startsWith('image/'));
  const voixTotal = sondage.reduce((n, o) => n + Number(o.voix), 0);
  const aVote = sondage.some((o) => o.mien);
  const chemin = `/communaute/${id}`;

  const Aimer = ({ cible, votes, monVote, grand }: { cible: string; votes: number; monVote: boolean; grand?: boolean }) => (
    <form action={voter}>
      <input type="hidden" name="cible" value={cible} />
      <input type="hidden" name="retour" value={chemin} />
      <button type="submit" className="post-action" aria-pressed={monVote} aria-label="J'aime"><PouceHaut size={grand ? 17 : 14} />{votes}</button>
    </form>
  );
  const Supprimer = ({ cible }: { cible: string }) => (
    <details className="post-plus">
      <summary>Supprimer</summary>
      <form action={supprimer}>
        <input type="hidden" name="cible" value={cible} />
        <BoutonEnvoi className="btn danger sm">Confirmer la suppression</BoutonEnvoi>
      </form>
    </details>
  );

  return (
    <>
      <Nav u={u} actif="communaute" />
      <main className="page">
        <div className="skool seule">
          <div className="fil">
            <Link href="/communaute" className="small muted">← Communauté</Link>
            <article className={`carte post ouverte${d.epinglee ? ' epinglee' : ''}`}>
              <header className="post-tete">
                <Link href={`/membres/${d.user_id}`}><Avatar id={d.user_id} name={d.name} email={d.email} photo_maj={d.photo_maj} admin={estAdmin(d.email)} niveau={niveaux.get(d.user_id)} /></Link>
                <div>
                  <Link href={`/membres/${d.user_id}`}><b>{d.name || 'Membre'}</b></Link>
                  <span className="small faint">{ilYa(d.created_at)}{estAdmin(d.email) ? ' · Formateur' : ''}{d.categorie ? ` · ${d.categorie}` : ''}</span>
                </div>
                {d.statut === 'en_attente' ? <span className="post-epingle">En attente de validation</span>
                  : d.epinglee ? <span className="post-epingle"><Epingle size={15} />Épinglé</span> : null}
              </header>
              {d.statut === 'en_attente' && u.admin ? (
                <div className="post-moderation">
                  <span className="small">Publication avec un lien, une vidéo ou une pièce jointe : visible des membres après votre validation.</span>
                  <form action={moderer}><input type="hidden" name="cible" value={d.id} /><input type="hidden" name="decision" value="refuser" /><BoutonEnvoi className="btn discret sm">Refuser</BoutonEnvoi></form>
                  <form action={moderer}><input type="hidden" name="cible" value={d.id} /><input type="hidden" name="decision" value="valider" /><BoutonEnvoi className="btn primaire sm">Valider</BoutonEnvoi></form>
                </div>
              ) : d.statut === 'en_attente' ? (
                <div className="post-moderation"><span className="small">Votre publication sera visible des autres membres dès que le formateur l&apos;aura validée.</span></div>
              ) : null}
              <h1 className="post-titre grand">{d.titre}</h1>
              {d.corps ? <p className="post-texte"><TexteLiens texte={d.corps} /></p> : null}
              {video ? <div className="post-video"><iframe src={video.embed} title={d.titre} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen loading="lazy" /></div> : null}
              {d.gif_url ? <img className="post-gif" src={d.gif_url} alt="" /> : null}
              {images.length ? (
                <div className={`post-images n${Math.min(images.length, 4)}`}>
                  {images.map((p) => <a key={p.id} href={`/api/piece/${p.id}`} target="_blank" rel="noopener"><img src={`/api/piece/${p.id}`} alt={p.nom} /></a>)}
                </div>
              ) : null}
              {fichiers.length ? (
                <div className="post-fichiers">
                  {fichiers.map((p) => <a key={p.id} href={`/api/piece/${p.id}`} className="composer-joint"><Fichier size={16} /><span>{p.nom}</span><span className="faint small">{Math.max(1, Math.round(p.taille / 1000))} Ko</span></a>)}
                </div>
              ) : null}
              {sondage.length ? (
                <div className="post-sondage">
                  {sondage.map((o) => {
                    const pct = voixTotal ? Math.round((Number(o.voix) / voixTotal) * 100) : 0;
                    return (
                      <form key={o.id} action={voterSondage}>
                        <input type="hidden" name="option" value={o.id} />
                        <button type="submit" className={`sondage-option${o.mien ? ' mien' : ''}`} disabled={d.statut !== 'publiee'} aria-pressed={o.mien}>
                          <span className="sondage-rond" aria-hidden="true" />
                          <span className="sondage-boite">
                            {aVote ? <i style={{ width: `${pct}%` }} /> : null}
                            <span className="sondage-texte">{o.texte}</span>
                            {aVote && Number(o.voix) > 0 ? (
                              <span className="sondage-voix">
                                {o.votants?.length ? <span className="visages">{o.votants.map((v) => <Avatar key={v.id} id={v.id} name={v.name} email={v.email} photo_maj={v.photo_maj} petit />)}</span> : null}
                                <b>{o.voix} vote{Number(o.voix) > 1 ? 's' : ''}</b>
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </form>
                    );
                  })}
                  <span className="small faint">{voixTotal} vote{voixTotal > 1 ? 's' : ''}</span>
                </div>
              ) : null}
              <footer className="post-pied">
                <Aimer cible={d.id} votes={d.votes} monVote={d.mon_vote} grand />
                <span className="post-action"><Bulle size={17} />{reponses.length}</span>
                <span className="post-outils">
                  {u.admin ? (
                    <form action={epingler}>
                      <input type="hidden" name="cible" value={d.id} />
                      <button type="submit" className="post-lien-texte">{d.epinglee ? 'Désépingler' : 'Épingler'}</button>
                    </form>
                  ) : null}
                  {d.user_id === u.id || u.admin ? <Supprimer cible={d.id} /> : null}
                </span>
              </footer>

              <div className="commentaires">
                {reponses.map((x) => (
                  <div key={x.id} className="com">
                    <Link href={`/membres/${x.user_id}`}><Avatar id={x.user_id} name={x.name} email={x.email} photo_maj={x.photo_maj} admin={estAdmin(x.email)} petit niveau={niveaux.get(x.user_id)} /></Link>
                    <div>
                      <div className="com-bulle">
                        <div className="com-tete">
                          <Link href={`/membres/${x.user_id}`}><b>{x.name || 'Membre'}</b></Link>
                          {estAdmin(x.email) ? <span className="small faint">Formateur</span> : null}
                          <span className="small faint">· {ilYa(x.created_at)}</span>
                        </div>
                        <p>{x.corps}</p>
                      </div>
                      <div className="com-outils">
                        <Aimer cible={x.id} votes={x.votes} monVote={x.mon_vote} />
                        {x.user_id === u.id || u.admin ? <Supprimer cible={x.id} /> : null}
                      </div>
                    </div>
                  </div>
                ))}
                <div className="com">
                  <Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} admin={u.admin} petit />
                  {u.prenom ? <FormReponse discussionId={d.id} /> : <p className="small"><Link className="lien" href="/compte">Ajoutez votre prénom dans votre profil</Link> pour commenter.</p>}
                </div>
              </div>
            </article>
          </div>
        </div>
      </main>
      <Pied />
    </>
  );
}
