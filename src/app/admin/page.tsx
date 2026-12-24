import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { chiffres, abonnes, revenus, type Abonne, type Periode } from '@/lib/metriques';
import { dateCourte, euros, ilYa, initiales, pourcent } from '@/lib/format';
import { estAdmin, adminEmails, siteUrl } from '@/lib/config';
import { emailsManquants } from '@/lib/domaine';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormCommentaire from '@/components/FormCommentaire';
import { creerInvitationAdmin, arreterInvitationAdmin, reprendreInvitationAdmin, creerProduit, envoyerAnnonce, enregistrerEncart, supprimerEncart, deplacerEncart, masquerCommentaire, enregistrerGiphy, enregistrerPixels, ajouterAccesGlobal, retirerAccesGlobal, offrirAccesAdmin, enregistrerMarque, enregistrerVente, enregistrerNiveaux } from './actions';
import { nomsNiveaux, SEUILS } from '@/lib/points';
import { PIXELS, lirePixels } from '@/lib/pixels';
import { lireReglage } from '@/lib/reglages';
import ReglagesPaiements from '@/components/ReglagesPaiements';
import ReglagesOutils from '@/components/ReglagesOutils';
import ChampsMarque from '@/components/ChampsMarque';
import { marque, vente, merci, IMAGES_VENTE_MAX } from '@/lib/marque';
import { studioOuvert } from '@/lib/outils';
import ChampImage from '@/components/ChampImage';
import ChampImages from '@/components/ChampImages';
import Copier from '@/components/Copier';
import Ajout from '@/components/Ajout';
import { listeInvitations, etat as etatInvitation, type EtatInvitation } from '@/lib/invitations';
import { activite, serieActivite, type Serie } from '@/lib/activite';
import Confirmer from '@/components/Confirmer';

export const generateMetadata = async () => ({ title: (await studioOuvert()) ? 'Courses' : 'Admin' });
export const maxDuration = 300;

const ONGLETS = ['contenu', 'abonnes', 'partis', 'commentaires', 'activite', 'annonces', 'encarts', 'invitations', 'chiffres', 'reglages', 'integrations'] as const;
// Les réglages de l'espace d'un côté, les services branchés de l'autre, chacun avec ses sous-onglets.
const REGLAGES = ['marque', 'seo', 'vente', 'niveaux', 'outils'] as const;
const INTEGRATIONS = ['paiements', 'communaute', 'pixels', 'reprise'] as const;
type Reglage = (typeof REGLAGES)[number] | (typeof INTEGRATIONS)[number];
type Onglet = (typeof ONGLETS)[number];
const LIBELLES: Record<Onglet, string> = {
  contenu: 'Courses', abonnes: 'Members', partis: 'Churn', commentaires: 'Comments', activite: 'Activity', annonces: 'Announcements', encarts: 'Promo cards',
  invitations: 'Invites', chiffres: 'Revenue', reglages: 'Settings', integrations: 'Integrations',
};
// Quand l'espace membre est seul, son admin s'ouvre sur les revenus ; sous le studio, les ventes ont leur module.
const ONGLETS_SEUL: Onglet[] = ['chiffres', 'activite', 'abonnes', 'partis', 'commentaires', 'contenu', 'annonces', 'encarts', 'invitations', 'reglages', 'integrations'];

const STATUT: Record<Abonne['statut'], [string, string]> = {
  actif: ['Active', 'vert'], resilie: ['Canceled, ends at period end', 'orange'], retard: ['Payment failed', 'rouge'], client: ['Customer', 'violet'], parti: ['Churn', ''],
};

export default async function Admin({ searchParams }: { searchParams: Promise<{ onglet?: string; r?: string; q?: string; periode?: string; serie?: string }> }) {
  await exigerAdmin();
  const [sp, studio] = await Promise.all([searchParams, studioOuvert()]);
  // Sous le studio, c'est le premier des premiers pas du tableau de bord.
  const emails = studio ? null : await emailsManquants();
  // Les anciennes adresses (?onglet=paiements…) mènent au réglage correspondant.
  const dans = (l: readonly string[], v?: string) => l.includes(v ?? '');
  const ancien = dans(REGLAGES, sp.onglet) || dans(INTEGRATIONS, sp.onglet) ? (sp.onglet as Reglage) : null;
  const onglet: Onglet = ancien ? (dans(REGLAGES, ancien) ? 'reglages' : 'integrations') : dans(ONGLETS, sp.onglet) ? (sp.onglet as Onglet) : studio ? 'contenu' : 'chiffres';
  // Sous le studio, le choix des outils et la reprise d'un compte sont dans ses réglages.
  const liste: readonly Reglage[] = onglet === 'integrations' ? INTEGRATIONS.filter((x) => !studio || x !== 'reprise') : REGLAGES.filter((x) => !studio || x !== 'outils');
  const reglage: Reglage = dans(liste, ancien ?? sp.r) ? ((ancien ?? sp.r) as Reglage) : liste[0];
  const [{ n: sansReponse }] = await q<{ n: number }>(
    `select count(*)::int as n from comments c join users u on u.id = c.user_id where c.parent_id is null and c.deleted_at is null and c.hidden_at is null
     and not exists (select 1 from comments r join users ru on ru.id = r.user_id where r.parent_id = c.id and r.deleted_at is null and ru.email = any($1::text[]))
     and not (u.email = any($1::text[]))`, [[...adminEmails()]]);
  // Les ventes des tunnels se lisent dans Sales ; cet onglet ne sert qu'aux paiements arrivés d'ailleurs (Whop, liens Stripe).
  const [{ horsTunnels }] = await q<{ horsTunnels: boolean }>(`select exists(select 1 from payments) as "horsTunnels"`);

  return (
    <>
      <main className="page studio">
        <div className="entete-page"><h1 className="titre-page">{studio ? 'Courses' : 'Admin'}</h1></div>
        {emails ? <div className="message info manque"><span>{emails.texte}</span><a className="btn sm" href={emails.href} target="_blank" rel="noopener">{emails.bouton}</a></div> : null}
        <Onglets base="/admin" actif={onglet} onglets={(studio ? ONGLETS.filter((x) => x !== 'chiffres' || horsTunnels || onglet === 'chiffres') : ONGLETS_SEUL).map((x) => ({
          id: x, label: studio && x === 'chiffres' ? 'Outside sales' : LIBELLES[x], compte: x === 'commentaires' ? Number(sansReponse) : undefined,
        }))} />
        {onglet === 'reglages' ? (
          <Onglets base="/admin" extra="onglet=reglages" param="r" actif={reglage} onglets={[
            { id: 'marque', label: 'Identity' }, { id: 'seo', label: 'Google' }, { id: 'vente', label: 'Sales page' }, { id: 'niveaux', label: 'Levels' }, ...(studio ? [] : [{ id: 'outils', label: 'Tools' }]),
          ]} />
        ) : null}
        {onglet === 'integrations' ? (
          <Onglets base="/admin" extra="onglet=integrations" param="r" actif={reglage} onglets={[
            { id: 'paiements', label: 'Payments' }, { id: 'communaute', label: 'Giphy' }, { id: 'pixels', label: 'Pixels' }, ...(studio ? [] : [{ id: 'reprise', label: 'systeme.io' }]),
          ]} />
        ) : null}
        {onglet === 'chiffres' ? <Chiffres periode={sp.periode === 'semaine' || sp.periode === 'mois' ? sp.periode : 'jour'} /> : null}
        {onglet === 'activite' ? <OngletActivite serie={sp.serie === 'visiteurs' ? 'visiteurs' : 'membres'} periode={sp.periode === 'semaine' || sp.periode === 'mois' ? sp.periode : 'jour'} /> : null}
        {onglet === 'abonnes' ? <Abonnes filtre="actifs" recherche={sp.q ?? ''} /> : null}
        {onglet === 'partis' ? <Abonnes filtre="partis" recherche={sp.q ?? ''} /> : null}
        {onglet === 'commentaires' ? <Commentaires filtre={sp.q === 'tous' ? 'tous' : 'sans-reponse'} /> : null}
        {onglet === 'contenu' ? <Contenu studio={studio} /> : null}
        {onglet === 'annonces' ? <Annonces /> : null}
        {onglet === 'encarts' ? <Encarts /> : null}
        {onglet === 'invitations' ? <Invitations /> : null}
        {onglet === 'integrations' && reglage === 'paiements' ? <Paiements /> : null}
        {onglet === 'reglages' && reglage === 'marque' ? <MarqueReglages partie="identite" /> : null}
        {onglet === 'reglages' && reglage === 'seo' ? <MarqueReglages partie="seo" /> : null}
        {onglet === 'reglages' && reglage === 'vente' ? <VenteReglages /> : null}
        {onglet === 'reglages' && reglage === 'niveaux' ? <NiveauxReglages /> : null}
        {onglet === 'reglages' && reglage === 'outils' ? <ReglagesOutils /> : null}
        {onglet === 'integrations' && reglage === 'communaute' ? <CommunauteReglages /> : null}
        {onglet === 'integrations' && reglage === 'pixels' ? <PixelsReglages /> : null}
        {onglet === 'integrations' && reglage === 'reprise' ? <div className="carte admin-item" style={{ maxWidth: 620 }}><div className="t"><b>Move from systeme.io</b><small>Bring over your courses and the people who have access.</small></div><Link className="btn sm" href="/admin/reprise">Open</Link></div> : null}
      </main>
    </>
  );
}

async function Chiffres({ periode }: { periode: Periode }) {
  const c = await chiffres();
  const serie = await revenus(periode, c.devise);
  const e = (n: number, d = 0) => euros(n, c.devise, d);
  const max = Math.max(1, ...serie.map((m) => m.montant));
  const date = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');
  const etiquette = (d: string) => periode === 'mois' ? date(d, { month: 'short' }) : periode === 'semaine' ? date(d, { day: 'numeric', month: 'short' }) : date(d, { day: 'numeric' });
  const detail = (d: string) => periode === 'mois' ? date(d, { month: 'long', year: 'numeric' }) : periode === 'semaine' ? `Week of ${date(d, { day: 'numeric', month: 'long' })}` : date(d, { weekday: 'long', day: 'numeric', month: 'long' });
  const titre = { jour: 'per day, last 30 days', semaine: 'per week, last 12 weeks', mois: 'per month, last 12 months' }[periode];
  return (
    <>
      <div className="tuiles">
        <div className="carte tuile"><small>MRR</small><b>{e(c.mrr)}</b><span>monthly subscriptions, excl. tax</span></div>
        <div className="carte tuile"><small>ARR</small><b>{e(c.arr)}</b><span>{c.arrPartant ? `incl. ${e(c.arrPartant)} canceled at period end` : 'annual subscriptions + MRR × 12, excl. tax'}</span></div>
        <div className="carte tuile"><small>Active subscribers</small><b className="tnum">{c.abonnesActifs}</b><span>current paid subscriptions</span></div>
        <div className="carte tuile"><small>Revenue per subscriber</small><b>{e(c.arpu, 2)}</b><span>per year, on average</span></div>
        <div className="carte tuile"><small>Revenue collected</small><b>{e(c.revenuTotal)}</b><span>{e(c.revenu30j)} in the last 30 days</span></div>
        <div className="carte tuile"><small>Revenue per customer</small><b>{e(c.revenuParClient)}</b><span>collected all time, {c.clientsPayants} paying customers</span></div>
        <div className="carte tuile"><small>Churn, last 30 days</small><b className="tnum">{c.departs30j}</b><span>churn rate: {pourcent(c.tauxDepart30j)}</span></div>
        <div className="carte tuile"><small>Failed payments</small><b className="tnum">{c.enRetard}</b><span>{c.clientsActifs} customers have access in total</span></div>
      </div>
      <div className="carte graph">
        <div className="graph-tete">
          <h3>Revenue collected {titre}, excl. tax</h3>
          <nav className="segments" aria-label="Period">
            {(['jour', 'semaine', 'mois'] as const).map((x) => (
              <Link key={x} href={`/admin?onglet=chiffres&periode=${x}`} scroll={false} aria-current={periode === x ? 'page' : undefined}>
                {{ jour: 'Day', semaine: 'Week', mois: 'Month' }[x]}
              </Link>
            ))}
          </nav>
        </div>
        <div className={`colonnes ${periode}`} style={{ gridTemplateColumns: `repeat(${serie.length}, 1fr)` }} role="img" aria-label={`Revenue collected ${titre}`}>
          {serie.map((m) => (
            <div key={m.debut} className="colonne" title={`${detail(m.debut)}: ${e(m.montant)}`}>
              <em>{e(m.montant)}</em>
              <i style={{ height: `${Math.max(1, (m.montant / max) * 140)}px` }} />
              <span>{etiquette(m.debut)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

// L'activité des membres (DAU, WAU, MAU, connectés, visites) et le trafic de la page de vente.
async function OngletActivite({ serie, periode }: { serie: Serie; periode: Periode }) {
  const a = await activite();
  const points = await serieActivite(serie, periode);
  const max = Math.max(1, ...points.map((p) => p.n));
  const nb = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n));
  const date = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');
  const etiquette = (d: string) => periode === 'mois' ? date(d, { month: 'short' }) : periode === 'semaine' ? date(d, { day: 'numeric', month: 'short' }) : date(d, { day: 'numeric' });
  const detail = (d: string) => periode === 'mois' ? date(d, { month: 'long', year: 'numeric' }) : periode === 'semaine' ? `Week of ${date(d, { day: 'numeric', month: 'long' })}` : date(d, { weekday: 'long', day: 'numeric', month: 'long' });
  const quoi = serie === 'membres' ? 'Active members' : 'Sales page visitors';
  const titre = { jour: 'per day, last 30 days', semaine: 'per week, last 12 weeks', mois: 'per month, last 12 months' }[periode];
  const lien = (s: Serie, p: Periode) => `/admin?onglet=activite&serie=${s}&periode=${p}`;
  const duree = a.dureeMoyenneMin >= 60 ? `${Math.floor(a.dureeMoyenneMin / 60)}h ${String(Math.round(a.dureeMoyenneMin % 60)).padStart(2, '0')}m` : `${nb(a.dureeMoyenneMin)} min`;
  return (
    <>
      <div className="tuiles">
        <div className="carte tuile"><small>Online now</small><b className="tnum">{nb(a.enLigne)}</b><span>members active in the last 5 minutes</span></div>
        <div className="carte tuile"><small>DAU</small><b className="tnum">{nb(a.dau)}</b><span>members who visited today{a.mau ? `, ${pourcent(a.dau / a.mau)} of MAU` : ''}</span></div>
        <div className="carte tuile"><small>WAU</small><b className="tnum">{nb(a.wau)}</b><span>members who visited in the last 7 days</span></div>
        <div className="carte tuile"><small>MAU</small><b className="tnum">{nb(a.mau)}</b><span>members who visited in the last 30 days</span></div>
        <div className="carte tuile"><small>Visits, last 30 days</small><b className="tnum">{nb(a.visites30j)}</b><span>average duration: {duree}</span></div>
        <div className="carte tuile"><small>Never logged in</small><b className="tnum">{nb(a.jamaisVenus)}</b><span>out of {nb(a.abonnes)} members with access</span></div>
        <div className="carte tuile"><small>Sales page</small><b className="tnum">{nb(a.visiteurs30j)}</b><span>visitors in the last 30 days, {nb(a.visiteursJour)} today, {nb(a.vues30j)} page views</span></div>
        <div className="carte tuile"><small>Conversion</small><b className="tnum">{a.visiteurs30j ? pourcent(a.ventes30j / a.visiteurs30j) : '–'}</b><span>{nb(a.ventes30j)} sales from {nb(a.visiteurs30j)} visitors, 30 days</span></div>
      </div>
      <div className="carte graph">
        <div className="graph-tete">
          <h3>{quoi} {titre}</h3>
          <div className="ligne" style={{ gap: 8 }}>
            <nav className="segments" aria-label="Series">
              {(['membres', 'visiteurs'] as const).map((s) => (
                <Link key={s} href={lien(s, periode)} scroll={false} aria-current={serie === s ? 'page' : undefined}>{{ membres: 'Members', visiteurs: 'Sales page' }[s]}</Link>
              ))}
            </nav>
            <nav className="segments" aria-label="Period">
              {(['jour', 'semaine', 'mois'] as const).map((x) => (
                <Link key={x} href={lien(serie, x)} scroll={false} aria-current={periode === x ? 'page' : undefined}>{{ jour: 'Day', semaine: 'Week', mois: 'Month' }[x]}</Link>
              ))}
            </nav>
          </div>
        </div>
        <div className={`colonnes ${periode}`} style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }} role="img" aria-label={`${quoi} ${titre}`}>
          {points.map((p) => (
            <div key={p.debut} className="colonne" title={`${detail(p.debut)}: ${nb(p.n)}`}>
              <em>{nb(p.n)}</em>
              <i style={{ height: `${Math.max(1, (p.n / max) * 140)}px` }} />
              <span>{etiquette(p.debut)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

async function Abonnes({ filtre, recherche }: { filtre: 'actifs' | 'partis'; recherche: string }) {
  const liste = await abonnes(filtre, recherche);
  const onglet = filtre === 'partis' ? 'partis' : 'abonnes';
  const formations = filtre === 'actifs' ? await q<{ id: string; title: string }>(`select id, title from products order by position, created_at`) : [];
  return (
    <>
      {filtre === 'actifs' ? (
        <div style={{ marginBottom: 16 }}><Ajout label="Give access">
          <div>
            <FormAdmin action={offrirAccesAdmin} bouton="Give access">
              <div className="grille-2">
                <label className="champ"><span>Email address</span><input className="input" name="email" type="email" required /></label>
                <label className="champ"><span>Access</span>
                  <select className="select" name="cible">
                    <option value="tout">All courses</option>
                    {formations.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </label>
              </div>
              <label className="case"><input type="checkbox" name="prevenir" defaultChecked /><span>Send them the access email</span></label>
            </FormAdmin>
          </div>
        </Ajout></div>
      ) : null}
      <form className="ligne" style={{ marginBottom: 16 }} action="/admin">
        <input type="hidden" name="onglet" value={onglet} />
        <input className="input" name="q" defaultValue={recherche} placeholder="Search by name or email" style={{ maxWidth: 360 }} />
        <button className="btn" type="submit">Search</button>
        <span className="faint small">{liste.length} {filtre === 'partis' ? 'churned' : `member${liste.length > 1 ? 's' : ''}`}</span>
      </form>
      {liste.length === 0 ? (
        <div className="carte vide"><b>{filtre === 'partis' ? 'No churn' : 'No subscribers'}</b>{recherche ? 'No results for this search.' : ''}</div>
      ) : (
        <div className="carte tableau-boite">
          <table className="tableau">
            <thead>
              <tr>
                <th>Member</th><th>Products</th><th>Status</th>
                {filtre === 'partis' ? <><th>Churned on</th><th className="nombre">Stayed</th></> : <><th className="nombre">ARR</th><th>Since</th></>}
                <th className="nombre">Total paid</th><th className="nombre">Lessons</th>
                <th className="nombre">Sessions</th><th>First session</th><th>Last session</th><th className="nombre">IP</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((a) => {
                const [label, couleur] = STATUT[a.statut];
                const jours = a.depuis && a.fin ? Math.max(0, Math.round((+new Date(a.fin) - +new Date(a.depuis)) / 86400e3)) : null;
                return (
                  <tr key={a.id}>
                    <td><Link href={`/admin/membres/${a.id}`} className="qui"><span className="avatar sm">{initiales(a.name, a.email)}</span><div><b>{a.name ?? '—'}</b><small>{a.email}</small></div></Link></td>
                    <td className="small">{a.produits ?? '—'}</td>
                    <td><span className={`badge ${couleur}`}>{label}</span></td>
                    {filtre === 'partis'
                      ? <><td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{dateCourte(a.fin)}</td><td className="nombre small">{jours === null ? '—' : jours < 60 ? `${jours} d` : `${Math.round(jours / 30)} mo`}</td></>
                      : <><td className="nombre">{a.arr ? euros(a.arr, undefined, 2) : '—'}</td><td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{dateCourte(a.depuis)}</td></>}
                    <td className="nombre">{euros(a.total, undefined, 2)}</td>
                    <td className="nombre">{a.progression}</td>
                    <td className="nombre">{a.sessions}</td>
                    <td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{a.premiere ? dateCourte(a.premiere) : '—'}</td>
                    <td className="small faint" style={{ whiteSpace: 'nowrap' }}>{a.derniere ? ilYa(a.derniere) : 'never'}</td>
                    <td className="nombre" title="Distinct IP addresses">{a.ips}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

async function Commentaires({ filtre }: { filtre: 'tous' | 'sans-reponse' }) {
  const admins = [...adminEmails()];
  const rows = await q<{ id: string; body: string; created_at: Date; hidden_at: Date | null; name: string | null; email: string; lesson_id: string; ltitle: string; lslug: string; pslug: string; ptitle: string; reponses: { body: string; email: string; name: string | null; created_at: string }[] | null }>(
    `select c.id, c.body, c.created_at, c.hidden_at, u.name, u.email, c.lesson_id, l.title as ltitle, l.slug as lslug, p.slug as pslug, p.title as ptitle,
       (select json_agg(json_build_object('body', r.body, 'email', ru.email, 'name', ru.name, 'created_at', r.created_at) order by r.created_at)
          from comments r join users ru on ru.id = r.user_id where r.parent_id = c.id and r.deleted_at is null) as reponses
     from comments c join users u on u.id = c.user_id join lessons l on l.id = c.lesson_id join products p on p.id = l.product_id
     where c.parent_id is null and c.deleted_at is null
       and ($1 = 'tous' or (c.hidden_at is null and not (u.email = any($2::text[])) and not exists (
         select 1 from comments r join users ru on ru.id = r.user_id where r.parent_id = c.id and r.deleted_at is null and ru.email = any($2::text[]))))
     order by c.created_at desc limit 200`, [filtre, admins]);
  return (
    <>
      <div className="ligne" style={{ marginBottom: 16 }}>
        <Link href="/admin?onglet=commentaires" className={`btn sm${filtre === 'sans-reponse' ? ' primaire' : ''}`}>Unanswered</Link>
        <Link href="/admin?onglet=commentaires&q=tous" className={`btn sm${filtre === 'tous' ? ' primaire' : ''}`}>All</Link>
      </div>
      {rows.length === 0 ? (
        <div className="carte vide"><b>{filtre === 'tous' ? 'No comments' : 'All caught up'}</b></div>
      ) : (
        <div className="admin-liste">
          {rows.map((c) => (
            <div key={c.id} className="carte commentaire-admin" style={c.hidden_at ? { opacity: .6 } : undefined}>
              <div className="ou"><Link href={`/p/${c.pslug}/${c.lslug}?onglet=commentaires`}>{c.ptitle} · {c.ltitle}</Link> · {ilYa(c.created_at)}{c.hidden_at ? ' · hidden' : ''}</div>
              <div className="commentaire" style={{ padding: 0 }}>
                <span className="avatar">{initiales(c.name, c.email)}</span>
                <div>
                  <div className="tete"><b>{c.name ?? 'Member'}</b><span className="faint small">{c.email}</span></div>
                  <p className="texte">{c.body}</p>
                  {c.reponses?.length ? (
                    <div className="reponses">
                      {c.reponses.map((r, i) => (
                        <div key={i} className="commentaire">
                          <span className={`avatar sm${estAdmin(r.email) ? ' admin' : ''}`}>{initiales(r.name, r.email)}</span>
                          <div><div className="tete"><b>{r.name ?? r.email}</b>{estAdmin(r.email) ? <span className="badge violet">Creator</span> : null}</div><p className="texte">{r.body}</p></div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div style={{ marginTop: 10 }}><FormCommentaire lessonId={c.lesson_id} parentId={c.id} placeholder="Your reply" compact /></div>
                  <form action={masquerCommentaire}>
                    <input type="hidden" name="id" value={c.id} />
                    <BoutonEnvoi className="btn discret sm">{c.hidden_at ? 'Unhide' : 'Hide this comment'}</BoutonEnvoi>
                  </form>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

async function Contenu({ studio }: { studio: boolean }) {
  const global = Boolean((await q(`select 1 from acces_global limit 1`)).length);
  const produits = await q<{ id: string; title: string; slug: string; published: boolean; payment_ref: string | null; offerte: boolean; lecons: number; publiees: number; pouces_haut: number; pouces_bas: number }>(
    `select p.id, p.title, p.slug, p.published, p.payment_ref,
       exists (select 1 from offers o where o.archived_at is null and (o.grants->>'whole_space' = 'true' or coalesce(o.grants->'courses', '[]'::jsonb) ? p.id::text)) as offerte,
       (select count(*)::int from lessons l where l.product_id = p.id) as lecons,
       (select count(*)::int from lessons l where l.product_id = p.id and l.published) as publiees,
       (select count(*)::int from lesson_votes v join lessons l on l.id = v.lesson_id where l.product_id = p.id and v.value = 1) as pouces_haut,
       (select count(*)::int from lesson_votes v join lessons l on l.id = v.lesson_id where l.product_id = p.id and v.value = -1) as pouces_bas
     from products p order by p.position, p.created_at`);
  return (
    <>
      <form action={creerProduit} className="ligne" style={{ marginBottom: 16 }}>
        <input className="input" name="title" required maxLength={120} placeholder="New course title" style={{ maxWidth: 360 }} />
        <BoutonEnvoi>Create course</BoutonEnvoi>
      </form>
      {produits.length === 0 ? (
        <div className="carte vide"><b>No courses yet</b>Create your first course, or <Link className="lien" href={studio ? '/studio/reprise' : '/admin/reprise'}>bring yours over from systeme.io</Link>. It stays a draft until you publish it.</div>
      ) : (
        <div className="admin-liste">
          {produits.map((p) => (
            <Link key={p.id} href={`/admin/produits/${p.id}`} className="carte admin-item">
              <div className="t">
                <b>{p.title}</b>
                <small>{p.publiees} of {p.lecons} lesson{p.lecons === 1 ? '' : 's'} published · {p.pouces_haut} up · {p.pouces_bas} down</small>
              </div>
              {p.payment_ref || p.offerte || global ? null : studio ? <span className="badge">Not in any offer</span> : <span className="badge rouge">Not linked to a payment</span>}
              <span className={`badge ${p.published ? 'vert' : 'orange'}`}>{p.published ? 'Published' : 'Coming soon'}</span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

async function Annonces() {
  const produits = await q<{ id: string; title: string }>(`select id, title from products order by position, created_at`);
  const recentes = await q<{ title: string; url: string; n: number; created_at: Date }>(
    `select title, url, count(*)::int as n, min(created_at) as created_at from notifications
     group by title, url, date_trunc('minute', created_at) order by min(created_at) desc limit 15`);
  return (
    <div className="grille-2" style={{ alignItems: 'start' }}>
      <div className="carte pad">
        <FormAdmin action={envoyerAnnonce} bouton="Send announcement" enCours="Sending…">
          <label className="champ"><span>Title</span><input className="input" name="title" required maxLength={160} placeholder="New module now live" /></label>
          <label className="champ"><span>Text</span><textarea className="textarea" name="body" maxLength={1000} placeholder="Optional" /></label>
          <label className="champ"><span>Link</span><input className="input" name="url" placeholder="/p/my-course" defaultValue="/accueil" /><small>A page in your space. The notification links to it.</small></label>
          <label className="champ">
            <span>To</span>
            <select className="select" name="product">
              <option value="">All members</option>
              {produits.map((p) => <option key={p.id} value={p.id}>Members of {p.title}</option>)}
            </select>
          </label>
          <label className="case"><input type="checkbox" name="email" /><span>Also send by email (to members who opted in)</span></label>
        </FormAdmin>
      </div>
      <div className="carte">
        {recentes.length === 0 ? <div className="vide"><b>No notifications sent yet</b></div> : (
          <table className="tableau">
            <thead><tr><th>Recent notifications</th><th className="nombre">Members</th></tr></thead>
            <tbody>{recentes.map((r, i) => <tr key={i}><td><b style={{ fontWeight: 600 }}>{r.title}</b><div className="faint small">{ilYa(r.created_at)}</div></td><td className="nombre">{r.n}</td></tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

async function Encarts() {
  const ctas = await q<{ id: string; title: string; body: string; button_label: string; url: string; image_url: string | null; active: boolean }>(`select * from ctas order by position, title`);
  const Champs = ({ c }: { c?: (typeof ctas)[number] }) => (
    <>
      {c ? <input type="hidden" name="id" value={c.id} /> : null}
      <div className="grille-2">
        <label className="champ"><span>Title</span><input className="input" name="title" required maxLength={120} defaultValue={c?.title} placeholder="Book a call with me" /></label>
        <label className="champ"><span>Button text</span><input className="input" name="button_label" required maxLength={40} defaultValue={c?.button_label} placeholder="Book now" /></label>
      </div>
      <label className="champ"><span>Text</span><input className="input" name="body" maxLength={300} defaultValue={c?.body} placeholder="30 minutes to get you unstuck" /></label>
      <label className="champ"><span>Link</span><input className="input" name="url" required defaultValue={c?.url} placeholder="https://" /></label>
      <ChampImage nom="image_url" label="Image" valeur={c?.image_url ?? null} />
      <label className="case"><input type="checkbox" name="active" defaultChecked={c ? c.active : true} /><span>Visible</span></label>
    </>
  );
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      {ctas.map((c) => (
        <div key={c.id} className="carte pad">
          <div className="ligne" style={{ justifyContent: 'flex-end', marginBottom: 6 }}>
            <form action={deplacerEncart} className="fleches"><input type="hidden" name="id" value={c.id} /><button name="sens" value="haut" aria-label="Move up">↑</button><button name="sens" value="bas" aria-label="Move down">↓</button></form>
            <Confirmer action={supprimerEncart} champs={{ id: c.id }} question="Delete this promo card?" classe="btn discret sm" />
          </div>
          <FormAdmin action={enregistrerEncart}><Champs c={c} /></FormAdmin>
        </div>
      ))}
      <Ajout label="Add a promo card" titre="New promo card">
        <FormAdmin action={enregistrerEncart} bouton="Add promo card"><Champs /></FormAdmin>
      </Ajout>
    </div>
  );
}

// Les liens d'invitation : ce que chacun ouvre, pour combien de temps, à combien de personnes, jusqu'à quand.
async function Invitations() {
  const [liste, formations] = await Promise.all([
    listeInvitations(),
    q<{ id: string; title: string }>(`select id, title from products order by position, created_at`),
  ]);
  const ETATS: Record<EtatInvitation, [string, string]> = { ouverte: ['Open', 'vert'], arretee: ['Stopped', ''], expiree: ['Expired', ''], complete: ['Full', 'orange'] };
  return (
    <div className="admin-liste" style={{ maxWidth: 860 }}>
      <div><Ajout label="Create an invite link" titre="New invite link">
        <p className="small muted" style={{ marginBottom: 16 }}>
          Whoever opens the link enters their email, gets a code to confirm it, then joins as a member.
          Access is free: it doesn&apos;t count toward your revenue. A link never grants admin rights.
        </p>
        <FormAdmin action={creerInvitationAdmin} bouton="Create link">
          <label className="champ"><span>Link name</span><input className="input" name="nom" required maxLength={80} placeholder="March podcast" /><small>Only you see this. It helps you find the link later.</small></label>
          <div className="grille-2">
            <label className="champ"><span>Gives access to</span>
              <select className="select" name="cible">
                <option value="tout">All courses</option>
                {formations.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <label className="champ"><span>Access duration</span>
              <select className="select" name="duree" defaultValue="">
                <option value="">Unlimited</option>
                <option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
                <option value="90">90 days</option><option value="365">1 year</option>
              </select>
            </label>
            <label className="champ"><span>Number of spots</span><input className="input" name="places" type="number" min={1} placeholder="Unlimited" /></label>
            <label className="champ"><span>Link works until</span><input className="input" name="expire_le" type="date" /><small>Empty: until you stop it.</small></label>
          </div>
        </FormAdmin>
      </Ajout></div>
      {liste.length === 0 ? (
        <div className="carte vide"><b>No invite links yet</b>Links you create show up here, with how many people joined through each one.</div>
      ) : liste.map((i) => {
        const [label, couleur] = ETATS[etatInvitation(i)];
        const details = [
          i.titre,
          i.duree_jours ? `${i.duree_jours === 365 ? '1-year' : `${i.duree_jours}-day`} access` : 'unlimited access',
          `${i.utilisations}${i.places !== null ? ` / ${i.places}` : ''} joined`,
          i.expire_le ? `until ${dateCourte(i.expire_le)}` : null,
        ].filter(Boolean).join(' · ');
        return (
          <div key={i.id} className="carte pad">
            <div className="ligne" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <b>{i.nom}</b><span className={`badge ${couleur}`}>{label}</span>
            </div>
            <p className="small muted" style={{ marginBottom: 12 }}>{details}</p>
            {i.lien ? <div style={{ marginBottom: 12 }}><Copier valeur={i.lien} /></div> : null}
            <div className="ligne">
              {i.actif ? (
                <>
                  <form action={arreterInvitationAdmin}><input type="hidden" name="id" value={i.id} /><BoutonEnvoi className="btn sm">Stop link</BoutonEnvoi></form>
                  <Confirmer action={arreterInvitationAdmin} champs={{ id: i.id, retirer: '1' }} label="Stop and remove access" question="Remove access for everyone who joined with this link?" oui="Remove access" enCours="Removing…" classe="btn discret sm" />
                </>
              ) : (
                <form action={reprendreInvitationAdmin}><input type="hidden" name="id" value={i.id} /><BoutonEnvoi className="btn sm">Reopen link</BoutonEnvoi></form>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

async function Paiements() {
  const globaux = await q<{ product_uuid: string; titre: string; buy_url: string | null }>(`select product_uuid, titre, buy_url from acces_global order by titre`);
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <ReglagesPaiements />
      <div className="carte pad">
        <b style={{ fontSize: 16 }}>All-access products</b>
        <p className="muted small" style={{ margin: '4px 0 14px' }}>A product or price that unlocks every course, including ones published later. To sell a single course, link it on its own page (Courses tab).</p>
        {globaux.map((g) => (
          <div key={g.product_uuid} className="ligne" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
            <div><b>{g.titre}</b><div className="faint small">{g.product_uuid}{g.buy_url ? ` · ${g.buy_url}` : ''}</div></div>
            <Confirmer action={retirerAccesGlobal} champs={{ ref: g.product_uuid }} label="Remove" question="Remove it? Members who bought it lose their courses and keep paying." enCours="Removing…" classe="btn discret sm" />
          </div>
        ))}
        <div style={{ marginTop: 10 }}><Ajout label="Add a product" titre="New all-access product" carte={false}>
        <FormAdmin action={ajouterAccesGlobal} bouton="Add product">
          <div className="grille-2">
            <label className="champ"><span>Payment provider ID</span><input className="input" name="ref" required placeholder="prod_…, plan_… or price_…" /></label>
            <label className="champ"><span>Name</span><input className="input" name="titre" required maxLength={120} placeholder="Annual membership" /></label>
          </div>
          <label className="champ"><span>Checkout link</span><input className="input" name="lien" placeholder="https://…" /><small>The “Unlock” button of any course without its own link goes here.</small></label>
        </FormAdmin>
        </Ajout></div>
      </div>
    </div>
  );
}

async function MarqueReglages({ partie }: { partie: 'identite' | 'seo' }) {
  const m = await marque();
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <div className="carte pad">
        {partie === 'seo' ? (
          <div className="champ" style={{ marginBottom: 18 }}>
            <span>Your space URL</span>
            <Copier valeur={siteUrl()} />
            <small>To change it, connect your own domain at your host, then update the site. Each course URL is set on its own page (Courses tab).</small>
          </div>
        ) : null}
        <FormAdmin action={enregistrerMarque}><ChampsMarque m={m} partie={partie} /></FormAdmin>
      </div>
    </div>
  );
}

async function VenteReglages() {
  const [v, t] = await Promise.all([vente(), merci()]);
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <div className="carte pad">
        <FormAdmin action={enregistrerVente}>
          <label className="case"><input type="checkbox" name="active" defaultChecked={v.active} /><span>Sales page live, at the root of the site</span></label>
          <label className="champ"><span>Title</span><input className="input" name="titre" maxLength={160} defaultValue={v.titre} /></label>
          <label className="champ"><span>Video</span><input className="input" name="video" maxLength={500} defaultValue={v.video} placeholder="https://youtu.be/…" /><small>YouTube, Vimeo, Wistia, Loom, or an .mp4 file. Shown first, at the top of the page.</small></label>
          <ChampImages nom="images" label="Images" valeurs={v.images} max={IMAGES_VENTE_MAX} />
          <label className="case"><input type="checkbox" name="montrer_membres" defaultChecked={v.montrerMembres} /><span>Show the number of members</span></label>
          <label className="case"><input type="checkbox" name="montrer_createur" defaultChecked={v.montrerCreateur} /><span>Show your name and photo</span></label>
          <label className="champ"><span>Pitch</span><textarea className="textarea" name="accroche" rows={4} maxLength={2000} defaultValue={v.accroche} /></label>
          <label className="champ"><span>What&apos;s included</span><textarea className="textarea" name="points" rows={6} defaultValue={v.points.join('\n')} /><small>One item per line.</small></label>
          <div className="grille-2">
            <label className="champ"><span>Price</span><input className="input" name="prix" maxLength={80} defaultValue={v.prix} placeholder="$297 per year" /></label>
            <label className="champ"><span>Note under the price</span><input className="input" name="mention" maxLength={200} defaultValue={v.mention} /></label>
          </div>
          <div className="grille-2">
            <label className="champ"><span>Payment link</span><input className="input" name="lien" defaultValue={v.lien} placeholder="https://buy.stripe.com/… or https://whop.com/checkout/…" /></label>
            <label className="champ"><span>Button text</span><input className="input" name="bouton" maxLength={40} defaultValue={v.bouton} /></label>
          </div>
          <label className="champ"><span>Whop plan (embedded checkout)</span><input className="input" name="plan_whop" defaultValue={v.planWhop} placeholder="plan_…" /><small>When set, the Whop checkout shows on the page and the button leads to it.</small></label>
          <label className="champ"><span>Thank-you page title</span><input className="input" name="merci_titre" maxLength={160} defaultValue={t.titre} /></label>
          <label className="champ"><span>Thank-you page text</span><textarea className="textarea" name="merci_texte" rows={3} maxLength={1000} defaultValue={t.texte} /><small>Payment providers send buyers back to /merci.</small></label>
        </FormAdmin>
      </div>
    </div>
  );
}

// Les noms des neuf niveaux du classement (un pouce reçu = un point, seuils de Skool).
async function NiveauxReglages() {
  const noms = await nomsNiveaux();
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <div className="carte pad">
        <FormAdmin action={enregistrerNiveaux} bouton="Save">
          {SEUILS.map((seuil, i) => (
            <label key={i} className="champ">
              <span>Level {i + 1} · from {seuil.toLocaleString('en-US')} points</span>
              <input className="input" name={`niveau${i + 1}`} defaultValue={noms[i]} maxLength={30} placeholder="Unnamed" />
            </label>
          ))}
        </FormAdmin>
      </div>
    </div>
  );
}

async function CommunauteReglages() {
  const cle = Boolean(await lireReglage('GIPHY_API_KEY'));
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <div className="carte pad">
        <div className="ligne" style={{ gap: 8, marginBottom: 14 }}>
          <span className={`badge ${cle ? 'vert' : 'orange'}`}>{cle ? 'GIF button enabled' : 'Giphy key needed'}</span>
        </div>
        <FormAdmin action={enregistrerGiphy} bouton="Save">
          <label className="champ">
            <span>Giphy API key</span>
            <input className="input" name="cle" type="password" autoComplete="off" placeholder={cle ? 'Already saved. Paste a new one to replace it' : 'Your Giphy app API key'} />
          </label>
        </FormAdmin>
      </div>
    </div>
  );
}


async function PixelsReglages() {
  const p = await lirePixels();
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      <div className="carte pad">
        <FormAdmin action={enregistrerPixels} bouton="Save">
          {PIXELS.map((x) => (
            <label key={x.nom} className="champ">
              <span>{x.label}</span>
              <input className="input" name={x.nom} defaultValue={p[x.nom] ?? ''} placeholder={x.exemple} autoComplete="off" spellCheck={false} />
            </label>
          ))}
        </FormAdmin>
      </div>
    </div>
  );
}
