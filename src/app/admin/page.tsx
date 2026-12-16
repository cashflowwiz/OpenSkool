import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { chiffres, abonnes, revenus, type Abonne, type Periode } from '@/lib/metriques';
import { dateCourte, euros, ilYa, initiales, pourcent } from '@/lib/format';
import { estAdmin, adminEmails, siteUrl } from '@/lib/config';
import Nav from '@/components/Nav';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormCommentaire from '@/components/FormCommentaire';
import { creerInvitationAdmin, arreterInvitationAdmin, reprendreInvitationAdmin, creerProduit, envoyerAnnonce, enregistrerEncart, supprimerEncart, deplacerEncart, masquerCommentaire, enregistrerGiphy, enregistrerPixels, ajouterAccesGlobal, retirerAccesGlobal, offrirAccesAdmin, enregistrerMarque, enregistrerVente, enregistrerNiveaux } from './actions';
import { nomsNiveaux, SEUILS } from '@/lib/points';
import { PIXELS, lirePixels } from '@/lib/pixels';
import { lireReglage } from '@/lib/reglages';
import ReglagesPaiements from '@/components/ReglagesPaiements';
import ChampsMarque from '@/components/ChampsMarque';
import { marque, vente, merci } from '@/lib/marque';
import Pied from '@/components/Pied';
import ChampImage from '@/components/ChampImage';
import Copier from '@/components/Copier';
import Ajout from '@/components/Ajout';
import { listeInvitations, etat as etatInvitation, type EtatInvitation } from '@/lib/invitations';
import { activite, serieActivite, type Serie } from '@/lib/activite';

export const metadata = { title: 'Admin' };
export const maxDuration = 300;

const ONGLETS = ['chiffres', 'activite', 'abonnes', 'partis', 'commentaires', 'contenu', 'annonces', 'encarts', 'invitations', 'reglages', 'integrations'] as const;
// Les réglages de l'espace d'un côté, les services branchés de l'autre, chacun avec ses sous-onglets.
const REGLAGES = ['marque', 'seo', 'vente', 'niveaux'] as const;
const INTEGRATIONS = ['paiements', 'communaute', 'pixels'] as const;
type Reglage = (typeof REGLAGES)[number] | (typeof INTEGRATIONS)[number];
type Onglet = (typeof ONGLETS)[number];

const STATUT: Record<Abonne['statut'], [string, string]> = {
  actif: ['Abonné', 'vert'], resilie: ['Résilié, en fin de période', 'orange'], retard: ['Paiement en échec', 'rouge'], client: ['Client', 'violet'], parti: ['Churn', ''],
};

export default async function Admin({ searchParams }: { searchParams: Promise<{ onglet?: string; r?: string; q?: string; periode?: string; serie?: string }> }) {
  const u = await exigerAdmin();
  const sp = await searchParams;
  // Les anciennes adresses (?onglet=paiements…) mènent au réglage correspondant.
  const dans = (l: readonly string[], v?: string) => l.includes(v ?? '');
  const ancien = dans(REGLAGES, sp.onglet) || dans(INTEGRATIONS, sp.onglet) ? (sp.onglet as Reglage) : null;
  const onglet: Onglet = ancien ? (dans(REGLAGES, ancien) ? 'reglages' : 'integrations') : dans(ONGLETS, sp.onglet) ? (sp.onglet as Onglet) : 'chiffres';
  const liste = onglet === 'integrations' ? INTEGRATIONS : REGLAGES;
  const reglage: Reglage = ancien ?? (dans(liste, sp.r) ? (sp.r as Reglage) : liste[0]);
  const [{ n: sansReponse }] = await q<{ n: number }>(
    `select count(*)::int as n from comments c join users u on u.id = c.user_id where c.parent_id is null and c.deleted_at is null and c.hidden_at is null
     and not exists (select 1 from comments r join users ru on ru.id = r.user_id where r.parent_id = c.id and r.deleted_at is null and ru.email = any($1::text[]))
     and not (u.email = any($1::text[]))`, [[...adminEmails()]]);

  return (
    <>
      <Nav u={u} actif="admin" />
      <main className="page">
        <div className="entete-page"><h1 className="titre-page">Admin</h1></div>
        <Onglets base="/admin" actif={onglet} onglets={[
          { id: 'chiffres', label: 'Chiffres' }, { id: 'activite', label: 'Activité' }, { id: 'abonnes', label: 'Abonnés' }, { id: 'partis', label: 'Churn' },
          { id: 'commentaires', label: 'Commentaires', compte: Number(sansReponse) }, { id: 'contenu', label: 'Contenu' },
          { id: 'annonces', label: 'Annonces' }, { id: 'encarts', label: 'Encarts' }, { id: 'invitations', label: 'Invitations' }, { id: 'reglages', label: 'Réglages' }, { id: 'integrations', label: 'Intégrations' },
        ]} />
        {onglet === 'reglages' ? (
          <Onglets base="/admin" extra="onglet=reglages" param="r" actif={reglage} onglets={[
            { id: 'marque', label: 'Identité' }, { id: 'seo', label: 'Google' }, { id: 'vente', label: 'Page de vente' }, { id: 'niveaux', label: 'Niveaux' },
          ]} />
        ) : null}
        {onglet === 'integrations' ? (
          <Onglets base="/admin" extra="onglet=integrations" param="r" actif={reglage} onglets={[
            { id: 'paiements', label: 'Paiements' }, { id: 'communaute', label: 'Giphy' }, { id: 'pixels', label: 'Pixels' },
          ]} />
        ) : null}
        {onglet === 'chiffres' ? <Chiffres periode={sp.periode === 'semaine' || sp.periode === 'mois' ? sp.periode : 'jour'} /> : null}
        {onglet === 'activite' ? <OngletActivite serie={sp.serie === 'visiteurs' ? 'visiteurs' : 'membres'} periode={sp.periode === 'semaine' || sp.periode === 'mois' ? sp.periode : 'jour'} /> : null}
        {onglet === 'abonnes' ? <Abonnes filtre="actifs" recherche={sp.q ?? ''} /> : null}
        {onglet === 'partis' ? <Abonnes filtre="partis" recherche={sp.q ?? ''} /> : null}
        {onglet === 'commentaires' ? <Commentaires filtre={sp.q === 'tous' ? 'tous' : 'sans-reponse'} /> : null}
        {onglet === 'contenu' ? <Contenu /> : null}
        {onglet === 'annonces' ? <Annonces /> : null}
        {onglet === 'encarts' ? <Encarts /> : null}
        {onglet === 'invitations' ? <Invitations /> : null}
        {onglet === 'integrations' && reglage === 'paiements' ? <Paiements /> : null}
        {onglet === 'reglages' && reglage === 'marque' ? <MarqueReglages partie="identite" /> : null}
        {onglet === 'reglages' && reglage === 'seo' ? <MarqueReglages partie="seo" /> : null}
        {onglet === 'reglages' && reglage === 'vente' ? <VenteReglages /> : null}
        {onglet === 'reglages' && reglage === 'niveaux' ? <NiveauxReglages /> : null}
        {onglet === 'integrations' && reglage === 'communaute' ? <CommunauteReglages /> : null}
        {onglet === 'integrations' && reglage === 'pixels' ? <PixelsReglages /> : null}
      </main>
      <Pied />
    </>
  );
}

async function Chiffres({ periode }: { periode: Periode }) {
  const c = await chiffres();
  const serie = await revenus(periode, c.devise);
  const e = (n: number, d = 0) => euros(n, c.devise, d);
  const max = Math.max(1, ...serie.map((m) => m.montant));
  const date = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');
  const etiquette = (d: string) => periode === 'mois' ? date(d, { month: 'short' }) : periode === 'semaine' ? date(d, { day: 'numeric', month: 'short' }) : date(d, { day: 'numeric' });
  const detail = (d: string) => periode === 'mois' ? date(d, { month: 'long', year: 'numeric' }) : periode === 'semaine' ? `semaine du ${date(d, { day: 'numeric', month: 'long' })}` : date(d, { weekday: 'long', day: 'numeric', month: 'long' });
  const titre = { jour: 'par jour, 30 derniers jours', semaine: 'par semaine, 12 dernières semaines', mois: 'par mois, 12 derniers mois' }[periode];
  return (
    <>
      <div className="tuiles">
        <div className="carte tuile"><small>MRR</small><b>{e(c.mrr)}</b><span>abonnements mensuels, hors taxes</span></div>
        <div className="carte tuile"><small>ARR</small><b>{e(c.arr)}</b><span>{c.arrPartant ? `dont ${e(c.arrPartant)} résiliés en fin de période` : 'abonnements annuels + MRR × 12, hors taxes'}</span></div>
        <div className="carte tuile"><small>Abonnés actifs</small><b className="tnum">{c.abonnesActifs}</b><span>abonnements payants en cours</span></div>
        <div className="carte tuile"><small>Revenu par abonné</small><b>{e(c.arpu, 2)}</b><span>par an, en moyenne</span></div>
        <div className="carte tuile"><small>Revenus encaissés</small><b>{e(c.revenuTotal)}</b><span>{e(c.revenu30j)} sur les 30 derniers jours</span></div>
        <div className="carte tuile"><small>Revenu par client</small><b>{e(c.revenuParClient)}</b><span>encaissé depuis le début, {c.clientsPayants} clients payants</span></div>
        <div className="carte tuile"><small>Churn sur 30 jours</small><b className="tnum">{c.departs30j}</b><span>taux de churn : {pourcent(c.tauxDepart30j)}</span></div>
        <div className="carte tuile"><small>Paiements en échec</small><b className="tnum">{c.enRetard}</b><span>{c.clientsActifs} clients ont un accès au total</span></div>
      </div>
      <div className="carte graph">
        <div className="graph-tete">
          <h3>Revenus encaissés {titre}, hors taxes</h3>
          <nav className="segments" aria-label="Période">
            {(['jour', 'semaine', 'mois'] as const).map((x) => (
              <Link key={x} href={`/admin?onglet=chiffres&periode=${x}`} scroll={false} aria-current={periode === x ? 'page' : undefined}>
                {{ jour: 'Jour', semaine: 'Semaine', mois: 'Mois' }[x]}
              </Link>
            ))}
          </nav>
        </div>
        <div className="colonnes" style={{ gridTemplateColumns: `repeat(${serie.length}, 1fr)` }} role="img" aria-label={`Revenus encaissés ${titre}`}>
          {serie.map((m) => (
            <div key={m.debut} className="colonne" title={`${detail(m.debut)} : ${e(m.montant)}`}>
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
  const nb = (n: number) => new Intl.NumberFormat('fr-FR').format(Math.round(n));
  const date = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');
  const etiquette = (d: string) => periode === 'mois' ? date(d, { month: 'short' }) : periode === 'semaine' ? date(d, { day: 'numeric', month: 'short' }) : date(d, { day: 'numeric' });
  const detail = (d: string) => periode === 'mois' ? date(d, { month: 'long', year: 'numeric' }) : periode === 'semaine' ? `semaine du ${date(d, { day: 'numeric', month: 'long' })}` : date(d, { weekday: 'long', day: 'numeric', month: 'long' });
  const quoi = serie === 'membres' ? 'Membres actifs' : 'Visiteurs de la page de vente';
  const titre = { jour: 'par jour, 30 derniers jours', semaine: 'par semaine, 12 dernières semaines', mois: 'par mois, 12 derniers mois' }[periode];
  const lien = (s: Serie, p: Periode) => `/admin?onglet=activite&serie=${s}&periode=${p}`;
  const duree = a.dureeMoyenneMin >= 60 ? `${Math.floor(a.dureeMoyenneMin / 60)} h ${String(Math.round(a.dureeMoyenneMin % 60)).padStart(2, '0')}` : `${nb(a.dureeMoyenneMin)} min`;
  return (
    <>
      <div className="tuiles">
        <div className="carte tuile"><small>Connectés maintenant</small><b className="tnum">{nb(a.enLigne)}</b><span>membres actifs ces 5 dernières minutes</span></div>
        <div className="carte tuile"><small>DAU</small><b className="tnum">{nb(a.dau)}</b><span>membres venus aujourd&apos;hui{a.mau ? `, ${pourcent(a.dau / a.mau)} du MAU` : ''}</span></div>
        <div className="carte tuile"><small>WAU</small><b className="tnum">{nb(a.wau)}</b><span>membres venus sur 7 jours</span></div>
        <div className="carte tuile"><small>MAU</small><b className="tnum">{nb(a.mau)}</b><span>membres venus sur 30 jours</span></div>
        <div className="carte tuile"><small>Visites sur 30 jours</small><b className="tnum">{nb(a.visites30j)}</b><span>durée moyenne : {duree}</span></div>
        <div className="carte tuile"><small>Jamais connectés</small><b className="tnum">{nb(a.jamaisVenus)}</b><span>sur {nb(a.abonnes)} membres qui ont un accès</span></div>
        <div className="carte tuile"><small>Page de vente</small><b className="tnum">{nb(a.visiteurs30j)}</b><span>visiteurs sur 30 jours, {nb(a.visiteursJour)} aujourd&apos;hui, {nb(a.vues30j)} pages vues</span></div>
        <div className="carte tuile"><small>Conversion</small><b className="tnum">{a.visiteurs30j ? pourcent(a.ventes30j / a.visiteurs30j) : '–'}</b><span>{nb(a.ventes30j)} ventes pour {nb(a.visiteurs30j)} visiteurs, 30 jours</span></div>
      </div>
      <div className="carte graph">
        <div className="graph-tete">
          <h3>{quoi} {titre}</h3>
          <div className="ligne" style={{ gap: 8 }}>
            <nav className="segments" aria-label="Série">
              {(['membres', 'visiteurs'] as const).map((s) => (
                <Link key={s} href={lien(s, periode)} scroll={false} aria-current={serie === s ? 'page' : undefined}>{{ membres: 'Membres', visiteurs: 'Page de vente' }[s]}</Link>
              ))}
            </nav>
            <nav className="segments" aria-label="Période">
              {(['jour', 'semaine', 'mois'] as const).map((x) => (
                <Link key={x} href={lien(serie, x)} scroll={false} aria-current={periode === x ? 'page' : undefined}>{{ jour: 'Jour', semaine: 'Semaine', mois: 'Mois' }[x]}</Link>
              ))}
            </nav>
          </div>
        </div>
        <div className="colonnes" style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }} role="img" aria-label={`${quoi} ${titre}`}>
          {points.map((p) => (
            <div key={p.debut} className="colonne" title={`${detail(p.debut)} : ${nb(p.n)}`}>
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
        <div style={{ marginBottom: 16 }}><Ajout label="Offrir un accès">
          <div>
            <FormAdmin action={offrirAccesAdmin} bouton="Offrir l'accès">
              <div className="grille-2">
                <label className="champ"><span>Adresse e-mail</span><input className="input" name="email" type="email" required /></label>
                <label className="champ"><span>Accès</span>
                  <select className="select" name="cible">
                    <option value="tout">Tout l&apos;espace</option>
                    {formations.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </label>
              </div>
              <label className="case"><input type="checkbox" name="prevenir" defaultChecked /><span>Lui envoyer l&apos;e-mail d&apos;accès</span></label>
            </FormAdmin>
          </div>
        </Ajout></div>
      ) : null}
      <form className="ligne" style={{ marginBottom: 16 }} action="/admin">
        <input type="hidden" name="onglet" value={onglet} />
        <input className="input" name="q" defaultValue={recherche} placeholder="Rechercher un nom ou une adresse" style={{ maxWidth: 360 }} />
        <button className="btn" type="submit">Rechercher</button>
        <span className="faint small">{liste.length} {filtre === 'partis' ? 'churn' : `membre${liste.length > 1 ? 's' : ''}`}</span>
      </form>
      {liste.length === 0 ? (
        <div className="carte vide"><b>{filtre === 'partis' ? 'Aucun churn' : 'Aucun abonné'}</b>{recherche ? 'Aucun résultat pour cette recherche.' : ''}</div>
      ) : (
        <div className="carte tableau-boite">
          <table className="tableau">
            <thead>
              <tr>
                <th>Membre</th><th>Produits</th><th>Statut</th>
                {filtre === 'partis' ? <><th>Churn le</th><th className="nombre">Resté</th></> : <><th className="nombre">ARR</th><th>Depuis</th></>}
                <th className="nombre">Total payé</th><th className="nombre">Leçons</th>
                <th className="nombre">Sessions</th><th>1re session</th><th>Dernière session</th><th className="nombre">IP</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((a) => {
                const [label, couleur] = STATUT[a.statut];
                const jours = a.depuis && a.fin ? Math.max(0, Math.round((+new Date(a.fin) - +new Date(a.depuis)) / 86400e3)) : null;
                return (
                  <tr key={a.id}>
                    <td><div className="qui"><span className="avatar sm">{initiales(a.name, a.email)}</span><div><b>{a.name ?? '—'}</b><small>{a.email}</small></div></div></td>
                    <td className="small">{a.produits ?? '—'}</td>
                    <td><span className={`badge ${couleur}`}>{label}</span></td>
                    {filtre === 'partis'
                      ? <><td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{dateCourte(a.fin)}</td><td className="nombre small">{jours === null ? '—' : jours < 60 ? `${jours} j` : `${Math.round(jours / 30)} mois`}</td></>
                      : <><td className="nombre">{a.arr ? euros(a.arr, undefined, 2) : '—'}</td><td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{dateCourte(a.depuis)}</td></>}
                    <td className="nombre">{euros(a.total, undefined, 2)}</td>
                    <td className="nombre">{a.progression}</td>
                    <td className="nombre">{a.sessions}</td>
                    <td className="tnum small" style={{ whiteSpace: 'nowrap' }}>{a.premiere ? dateCourte(a.premiere) : '—'}</td>
                    <td className="small faint" style={{ whiteSpace: 'nowrap' }}>{a.derniere ? ilYa(a.derniere) : 'jamais'}</td>
                    <td className="nombre" title="Adresses IP différentes">{a.ips}</td>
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
        <Link href="/admin?onglet=commentaires" className={`btn sm${filtre === 'sans-reponse' ? ' primaire' : ''}`}>Sans réponse</Link>
        <Link href="/admin?onglet=commentaires&q=tous" className={`btn sm${filtre === 'tous' ? ' primaire' : ''}`}>Tous</Link>
      </div>
      {rows.length === 0 ? (
        <div className="carte vide"><b>{filtre === 'tous' ? 'Aucun commentaire' : 'Tout a une réponse'}</b></div>
      ) : (
        <div className="admin-liste">
          {rows.map((c) => (
            <div key={c.id} className="carte commentaire-admin" style={c.hidden_at ? { opacity: .6 } : undefined}>
              <div className="ou"><Link href={`/p/${c.pslug}/${c.lslug}?onglet=commentaires`}>{c.ptitle} · {c.ltitle}</Link> · {ilYa(c.created_at)}{c.hidden_at ? ' · masqué' : ''}</div>
              <div className="commentaire" style={{ padding: 0 }}>
                <span className="avatar">{initiales(c.name, c.email)}</span>
                <div>
                  <div className="tete"><b>{c.name ?? 'Membre'}</b><span className="faint small">{c.email}</span></div>
                  <p className="texte">{c.body}</p>
                  {c.reponses?.length ? (
                    <div className="reponses">
                      {c.reponses.map((r, i) => (
                        <div key={i} className="commentaire">
                          <span className={`avatar sm${estAdmin(r.email) ? ' admin' : ''}`}>{initiales(r.name, r.email)}</span>
                          <div><div className="tete"><b>{r.name ?? r.email}</b>{estAdmin(r.email) ? <span className="badge violet">Formateur</span> : null}</div><p className="texte">{r.body}</p></div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div style={{ marginTop: 10 }}><FormCommentaire lessonId={c.lesson_id} parentId={c.id} placeholder="Votre réponse" compact /></div>
                  <form action={masquerCommentaire}>
                    <input type="hidden" name="id" value={c.id} />
                    <BoutonEnvoi className="btn discret sm">{c.hidden_at ? 'Réafficher' : 'Masquer ce commentaire'}</BoutonEnvoi>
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

async function Contenu() {
  const global = Boolean((await q(`select 1 from acces_global limit 1`)).length);
  const produits = await q<{ id: string; title: string; slug: string; published: boolean; payment_ref: string | null; lecons: number; publiees: number; pouces_haut: number; pouces_bas: number }>(
    `select p.id, p.title, p.slug, p.published, p.payment_ref,
       (select count(*)::int from lessons l where l.product_id = p.id) as lecons,
       (select count(*)::int from lessons l where l.product_id = p.id and l.published) as publiees,
       (select count(*)::int from lesson_votes v join lessons l on l.id = v.lesson_id where l.product_id = p.id and v.value = 1) as pouces_haut,
       (select count(*)::int from lesson_votes v join lessons l on l.id = v.lesson_id where l.product_id = p.id and v.value = -1) as pouces_bas
     from products p order by p.position, p.created_at`);
  return (
    <>
      <form action={creerProduit} className="ligne" style={{ marginBottom: 16 }}>
        <input className="input" name="title" required maxLength={120} placeholder="Titre d'un nouveau produit" style={{ maxWidth: 360 }} />
        <BoutonEnvoi>Créer le produit</BoutonEnvoi>
      </form>
      {produits.length === 0 ? (
        <div className="carte vide"><b>Aucun produit</b>Créez votre première formation : elle reste en brouillon tant que vous ne la publiez pas.</div>
      ) : (
        <div className="admin-liste">
          {produits.map((p) => (
            <Link key={p.id} href={`/admin/produits/${p.id}`} className="carte admin-item">
              <div className="t">
                <b>{p.title}</b>
                <small>{p.publiees} leçon{p.publiees > 1 ? 's' : ''} publiée{p.publiees > 1 ? 's' : ''} sur {p.lecons} · {p.pouces_haut} pour · {p.pouces_bas} contre</small>
              </div>
              {!p.payment_ref && !global ? <span className="badge rouge">Pas reliée à un paiement</span> : null}
              <span className={`badge ${p.published ? 'vert' : 'orange'}`}>{p.published ? 'En ligne' : 'À venir'}</span>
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
        <FormAdmin action={envoyerAnnonce} bouton="Envoyer l'annonce" enCours="Envoi…">
          <label className="champ"><span>Titre</span><input className="input" name="title" required maxLength={160} placeholder="Nouveau module en ligne" /></label>
          <label className="champ"><span>Texte</span><textarea className="textarea" name="body" maxLength={1000} placeholder="Facultatif" /></label>
          <label className="champ"><span>Lien</span><input className="input" name="url" placeholder="/p/ma-formation" defaultValue="/accueil" /><small>Une page de l&apos;espace : la notification y mène.</small></label>
          <label className="champ">
            <span>Pour</span>
            <select className="select" name="product">
              <option value="">Tous les membres</option>
              {produits.map((p) => <option key={p.id} value={p.id}>Membres de {p.title}</option>)}
            </select>
          </label>
          <label className="case"><input type="checkbox" name="email" /><span>Envoyer aussi par e-mail (aux membres qui l&apos;acceptent)</span></label>
        </FormAdmin>
      </div>
      <div className="carte">
        {recentes.length === 0 ? <div className="vide"><b>Aucune notification envoyée</b></div> : (
          <table className="tableau">
            <thead><tr><th>Dernières notifications</th><th className="nombre">Membres</th></tr></thead>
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
        <label className="champ"><span>Titre</span><input className="input" name="title" required maxLength={120} defaultValue={c?.title} placeholder="Un appel avec moi" /></label>
        <label className="champ"><span>Texte du bouton</span><input className="input" name="button_label" required maxLength={40} defaultValue={c?.button_label} placeholder="Réserver" /></label>
      </div>
      <label className="champ"><span>Texte</span><input className="input" name="body" maxLength={300} defaultValue={c?.body} placeholder="30 minutes pour débloquer votre situation" /></label>
      <label className="champ"><span>Lien</span><input className="input" name="url" required defaultValue={c?.url} placeholder="https://" /></label>
      <ChampImage nom="image_url" label="Image" valeur={c?.image_url ?? null} />
      <label className="case"><input type="checkbox" name="active" defaultChecked={c ? c.active : true} /><span>Affiché</span></label>
    </>
  );
  return (
    <div className="admin-liste" style={{ maxWidth: 760 }}>
      {ctas.map((c) => (
        <div key={c.id} className="carte pad">
          <div className="ligne" style={{ justifyContent: 'flex-end', marginBottom: 6 }}>
            <form action={deplacerEncart} className="fleches"><input type="hidden" name="id" value={c.id} /><button name="sens" value="haut" aria-label="Monter">↑</button><button name="sens" value="bas" aria-label="Descendre">↓</button></form>
            <details>
              <summary className="btn discret sm">Supprimer</summary>
              <form action={supprimerEncart} style={{ marginTop: 6 }}><input type="hidden" name="id" value={c.id} /><BoutonEnvoi className="btn danger sm">Confirmer la suppression</BoutonEnvoi></form>
            </details>
          </div>
          <FormAdmin action={enregistrerEncart}><Champs c={c} /></FormAdmin>
        </div>
      ))}
      <Ajout label="Ajouter un encart" titre="Nouvel encart">
        <FormAdmin action={enregistrerEncart} bouton="Ajouter l'encart"><Champs /></FormAdmin>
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
  const ETATS: Record<EtatInvitation, [string, string]> = { ouverte: ['Ouvert', 'vert'], arretee: ['Arrêté', ''], expiree: ['Expiré', ''], complete: ['Complet', 'orange'] };
  return (
    <div className="admin-liste" style={{ maxWidth: 860 }}>
      <div><Ajout label="Créer un lien d'invitation" titre="Nouveau lien d'invitation">
        <p className="small muted" style={{ marginBottom: 16 }}>
          La personne qui ouvre le lien donne son adresse e-mail, reçoit un code pour la confirmer, puis entre comme membre.
          L&apos;accès est offert : il ne compte pas dans vos revenus. Un lien ne donne jamais les droits d&apos;administrateur.
        </p>
        <FormAdmin action={creerInvitationAdmin} bouton="Créer le lien">
          <label className="champ"><span>Nom du lien</span><input className="input" name="nom" required maxLength={80} placeholder="Podcast de mars" /><small>Pour vous seul, pour le retrouver.</small></label>
          <div className="grille-2">
            <label className="champ"><span>Ce qu&apos;il ouvre</span>
              <select className="select" name="cible">
                <option value="tout">Tout l&apos;espace</option>
                {formations.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <label className="champ"><span>Durée de l&apos;accès</span>
              <select className="select" name="duree" defaultValue="">
                <option value="">Sans limite</option>
                <option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option>
                <option value="90">90 jours</option><option value="365">1 an</option>
              </select>
            </label>
            <label className="champ"><span>Nombre de places</span><input className="input" name="places" type="number" min={1} placeholder="Sans limite" /></label>
            <label className="champ"><span>Le lien marche jusqu&apos;au</span><input className="input" name="expire_le" type="date" /><small>Vide : jusqu&apos;à ce que vous l&apos;arrêtiez.</small></label>
          </div>
        </FormAdmin>
      </Ajout></div>
      {liste.length === 0 ? (
        <div className="carte vide"><b>Aucun lien d&apos;invitation</b>Les liens créés apparaissent ici, avec le nombre de personnes entrées par chacun.</div>
      ) : liste.map((i) => {
        const [label, couleur] = ETATS[etatInvitation(i)];
        const details = [
          i.titre,
          i.duree_jours ? `accès de ${i.duree_jours === 365 ? '1 an' : `${i.duree_jours} jours`}` : 'accès sans limite',
          `${i.utilisations}${i.places !== null ? ` / ${i.places}` : ''} entrée${i.utilisations > 1 ? 's' : ''}`,
          i.expire_le ? `jusqu'au ${dateCourte(i.expire_le)}` : null,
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
                  <form action={arreterInvitationAdmin}><input type="hidden" name="id" value={i.id} /><BoutonEnvoi className="btn sm">Arrêter le lien</BoutonEnvoi></form>
                  <form action={arreterInvitationAdmin}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="retirer" value="1" /><BoutonEnvoi className="btn discret sm">Arrêter et retirer les accès</BoutonEnvoi></form>
                </>
              ) : (
                <form action={reprendreInvitationAdmin}><input type="hidden" name="id" value={i.id} /><BoutonEnvoi className="btn sm">Rouvrir le lien</BoutonEnvoi></form>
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
        <b style={{ fontSize: 16 }}>Ce qui ouvre tout l&apos;espace</b>
        <p className="muted small" style={{ margin: '4px 0 14px' }}>Un produit ou un prix qui donne accès à toutes les formations, y compris celles publiées plus tard. Une formation vendue seule se relie dans sa fiche (onglet Contenu).</p>
        {globaux.map((g) => (
          <div key={g.product_uuid} className="ligne" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
            <div><b>{g.titre}</b><div className="faint small">{g.product_uuid}{g.buy_url ? ` · ${g.buy_url}` : ''}</div></div>
            <form action={retirerAccesGlobal}><input type="hidden" name="ref" value={g.product_uuid} /><BoutonEnvoi className="btn discret sm">Retirer</BoutonEnvoi></form>
          </div>
        ))}
        <div style={{ marginTop: 10 }}><Ajout label="Ajouter un produit" titre="Nouveau produit qui ouvre tout l'espace" carte={false}>
        <FormAdmin action={ajouterAccesGlobal} bouton="Ajouter le produit">
          <div className="grille-2">
            <label className="champ"><span>Identifiant chez le moyen de paiement</span><input className="input" name="ref" required placeholder="prod_…, plan_… ou price_…" /></label>
            <label className="champ"><span>Nom</span><input className="input" name="titre" required maxLength={120} placeholder="Abonnement annuel" /></label>
          </div>
          <label className="champ"><span>Lien d&apos;achat</span><input className="input" name="lien" placeholder="https://…" /><small>Le bouton « Débloquer » d&apos;une formation sans lien propre y mène.</small></label>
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
            <span>Adresse de l&apos;espace</span>
            <Copier valeur={siteUrl()} />
            <small>Pour la changer, reliez votre propre nom de domaine chez votre hébergeur, puis remettez le site en ligne. L&apos;adresse de chaque formation se règle dans sa fiche (onglet Contenu).</small>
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
          <label className="case"><input type="checkbox" name="active" defaultChecked={v.active} /><span>Page de vente en ligne, à la racine du site</span></label>
          <label className="champ"><span>Titre</span><input className="input" name="titre" maxLength={160} defaultValue={v.titre} /></label>
          <label className="champ"><span>Accroche</span><textarea className="textarea" name="accroche" rows={4} maxLength={2000} defaultValue={v.accroche} /></label>
          <label className="champ"><span>Ce qui est inclus</span><textarea className="textarea" name="points" rows={6} defaultValue={v.points.join('\n')} /><small>Un élément par ligne.</small></label>
          <div className="grille-2">
            <label className="champ"><span>Prix</span><input className="input" name="prix" maxLength={80} defaultValue={v.prix} placeholder="297 € par an" /></label>
            <label className="champ"><span>Mention sous le prix</span><input className="input" name="mention" maxLength={200} defaultValue={v.mention} /></label>
          </div>
          <div className="grille-2">
            <label className="champ"><span>Lien de paiement</span><input className="input" name="lien" defaultValue={v.lien} placeholder="https://buy.stripe.com/… ou https://whop.com/checkout/…" /></label>
            <label className="champ"><span>Texte du bouton</span><input className="input" name="bouton" maxLength={40} defaultValue={v.bouton} /></label>
          </div>
          <label className="champ"><span>Plan Whop (paiement dans la page)</span><input className="input" name="plan_whop" defaultValue={v.planWhop} placeholder="plan_…" /><small>Rempli, le paiement Whop s&apos;affiche dans la page à la place du bouton.</small></label>
          <label className="champ"><span>Titre de la page de remerciement</span><input className="input" name="merci_titre" maxLength={160} defaultValue={t.titre} /></label>
          <label className="champ"><span>Texte de la page de remerciement</span><textarea className="textarea" name="merci_texte" rows={3} maxLength={1000} defaultValue={t.texte} /><small>Les moyens de paiement renvoient l&apos;acheteur sur /merci.</small></label>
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
        <FormAdmin action={enregistrerNiveaux} bouton="Enregistrer">
          {SEUILS.map((seuil, i) => (
            <label key={i} className="champ">
              <span>Niveau {i + 1} · dès {seuil.toLocaleString('fr-FR')} point{seuil > 1 ? 's' : ''}</span>
              <input className="input" name={`niveau${i + 1}`} defaultValue={noms[i]} maxLength={30} placeholder="Sans nom" />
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
          <span className={`badge ${cle ? 'vert' : 'orange'}`}>{cle ? 'Bouton GIF en place' : 'Clé Giphy à coller'}</span>
        </div>
        <FormAdmin action={enregistrerGiphy} bouton="Enregistrer">
          <label className="champ">
            <span>Clé Giphy</span>
            <input className="input" name="cle" type="password" autoComplete="off" placeholder={cle ? 'Déjà enregistrée : collez-en une autre pour la remplacer' : 'Clé de l\u2019application Giphy'} />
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
        <FormAdmin action={enregistrerPixels} bouton="Enregistrer">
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
