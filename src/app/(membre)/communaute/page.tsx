// La Communauté, sur le modèle du fil de Skool : champ « Écrire quelque chose », questions en cartes, carte de la
// communauté à droite.
import Couverture from '@/components/Couverture';
import Link from 'next/link';
import { exigerUtilisateur } from '@/lib/auth';
import { accesCommunaute, carteCommunaute, categories, discussions, type Discussion } from '@/lib/communaute';
import { estAdmin } from '@/lib/config';
import { ilYa } from '@/lib/format';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Avatar from '@/components/Avatar';
import Composer from '@/components/Composer';
import { lireReglage } from '@/lib/reglages';
import { niveauxDe } from '@/lib/points';
import { lireVideo } from '@/lib/video';
import { Bulle, Epingle, PouceHaut, Sondage } from '@/components/icones';
import { moderer, voter } from './actions';

export const metadata = { title: 'Community' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Le sondage d'une publication, en lecture dans le fil : chaque option, sa part des votes ; on vote en ouvrant la publication.
function ApercuSondage({ options }: { options: { texte: string; voix: number }[] }) {
  const total = options.reduce((n, o) => n + o.voix, 0);
  return (
    <div className="fil-sondage">
      {options.map((o, i) => { const part = total ? Math.round((o.voix / total) * 100) : 0; return (
        <div key={i} className="fil-sondage-option"><i style={{ width: `${part}%` }} /><span>{o.texte}</span><span className="faint">{part}%</span></div>
      ); })}
      <span className="small faint"><Sondage size={14} />{total} {total === 1 ? 'vote' : 'votes'}</span>
    </div>
  );
}

// La petite image à droite d'une carte, comme chez Skool : première image jointe, GIF, ou image de la vidéo YouTube.
function vignette(d: Discussion): string | null {
  if (d.vignette) return `/api/piece/${d.vignette}`;
  if (d.gif_url) return d.gif_url;
  const v = lireVideo(d.video_url);
  const yt = v?.fournisseur === 'youtube' ? v.embed.match(/embed\/([^?]+)/)?.[1] : null;
  return yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null;
}

export default async function Communaute({ searchParams }: { searchParams: Promise<{ categorie?: string }> }) {
  const u = await exigerUtilisateur('/communaute');
  const { categorie: brute } = await searchParams;
  const categorie = brute && UUID.test(brute) ? brute : null;
  const acces = await accesCommunaute(u);
  const [liste, carte, cats] = acces ? await Promise.all([discussions(u, categorie), carteCommunaute(), categories()]) : [[], null, []];
  const niveaux = await niveauxDe(liste.map((d) => d.user_id));

  return (
    <>
      <Nav u={u} actif="communaute" />
      <main className="page">
        {!acces ? (
          <div className="carte vide"><b>Members only</b>The Community unlocks with access to a course.</div>
        ) : (
          <div className="skool">
            <div className="fil">
              {u.prenom ? (
                <Composer avatar={<Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} admin={u.admin} />}
                  nom={u.name || u.prenom || ''} communaute={carte?.titre ?? 'the Community'} categories={cats} gifDispo={Boolean(await lireReglage('GIPHY_API_KEY'))} />
              ) : (
                <Link href="/compte" className="carte composer">
                  <Avatar id={u.id} name={u.name} email={u.email} photo_maj={u.photo_maj} />
                  <span>Add your first name to your profile to post</span>
                </Link>
              )}

              {cats.length ? (
                <nav className="pastilles" aria-label="Categories">
                  <Link href="/communaute" aria-current={!categorie ? 'page' : undefined}>All</Link>
                  {cats.map((c) => <Link key={c.id} href={`/communaute?categorie=${c.id}`} aria-current={categorie === c.id ? 'page' : undefined}>{c.nom}</Link>)}
                </nav>
              ) : null}

              {liste.map((d) => { const img = vignette(d); return (
                <article key={d.id} className={`carte post${d.epinglee ? ' epinglee' : ''}${d.statut === 'en_attente' ? ' en-attente' : ''}`}>
                  <Link href={`/communaute/${d.id}`} className="post-lien" aria-label={d.titre} />
                  <header className="post-tete">
                    <Avatar id={d.user_id} name={d.name} email={d.email} photo_maj={d.photo_maj} admin={estAdmin(d.email)} niveau={niveaux.get(d.user_id)} />
                    <div>
                      <b>{d.name || 'Member'}</b>
                      <span className="small faint">{ilYa(d.created_at)}{estAdmin(d.email) ? ' · Creator' : ''}{d.categorie ? ` · ${d.categorie}` : ''}</span>
                    </div>
                    {d.statut === 'en_attente' ? <span className="post-epingle">Pending approval</span>
                      : d.epinglee ? <span className="post-epingle"><Epingle size={15} />Pinned</span> : null}
                  </header>
                  <div className={img ? 'post-milieu avec-image' : 'post-milieu'}>
                    <div>
                      <h2 className="post-titre">{d.titre}</h2>
                      {d.corps ? <p className="post-extrait">{d.corps}</p> : null}
                      {d.sondage_apercu?.length ? <ApercuSondage options={d.sondage_apercu} /> : null}
                    </div>
                    {img ? <img className="post-vignette" src={img} alt="" loading="lazy" /> : null}
                  </div>
                  <footer className="post-pied">
                    <form action={voter}>
                      <input type="hidden" name="cible" value={d.id} />
                      <input type="hidden" name="retour" value="/communaute" />
                      <button type="submit" className="post-action" aria-pressed={d.mon_vote} aria-label="Like"><PouceHaut size={17} />{d.votes}</button>
                    </form>
                    <span className="post-action"><Bulle size={17} />{d.reponses}</span>
                    {d.participants?.length ? (
                      <span className="visages">
                        {d.participants.map((p) => <Avatar key={p.id} id={p.id} name={p.name} email={p.email} photo_maj={p.photo_maj} petit />)}
                      </span>
                    ) : null}
                    {d.derniere_reponse ? <span className="small faint">Last comment {ilYa(d.derniere_reponse)}</span> : null}
                    {d.statut === 'en_attente' && u.admin ? (
                      <span className="post-outils">
                        <form action={moderer}><input type="hidden" name="cible" value={d.id} /><input type="hidden" name="decision" value="refuser" /><button type="submit" className="btn discret sm">Decline</button></form>
                        <form action={moderer}><input type="hidden" name="cible" value={d.id} /><input type="hidden" name="decision" value="valider" /><button type="submit" className="btn primaire sm">Approve</button></form>
                      </span>
                    ) : null}
                  </footer>
                </article>
              ); })}
              {liste.length === 0 ? <div className="carte vide"><b>No posts yet</b>Be the first to write one.</div> : null}
            </div>

            {carte ? (
              <aside className="carte communaute-carte">
                {carte.couverture ? <Couverture src={carte.couverture} prioritaire /> : null}
                <div className="communaute-corps">
                  <b>{carte.titre}</b>
                  <div className="communaute-chiffres">
                    <div><b>{carte.membres}</b><span>Members</span></div>
                    <div><b>{carte.enLigne}</b><span>Online</span></div>
                    <div><b>{carte.admins}</b><span>{carte.admins > 1 ? 'Creators' : 'Creator'}</span></div>
                  </div>
                  {carte.visages.length ? (
                    <div className="visages larges">
                      {carte.visages.map((p) => <Avatar key={p.id} id={p.id} name={p.name} email={p.email} photo_maj={p.photo_maj} petit />)}
                    </div>
                  ) : null}
                </div>
              </aside>
            ) : null}
          </div>
        )}
      </main>
      <Pied />
    </>
  );
}
