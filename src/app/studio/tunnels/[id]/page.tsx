import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { siteUrl } from '@/lib/config';
import { pourcent } from '@/lib/format';
import { afficherRevenu, chiffresEtapes, chiffresTunnels, PERIODES } from '@/lib/studio/tunnels/chiffres';
import { cheminEtape } from '@/lib/studio/tunnels/parcours';
import { GENRES, NOMS_GENRE } from '@/lib/studio/tunnels/modeles';
import { lireEtapes, lireTunnel, type Etape, type Tunnel } from '@/lib/studio/tunnels/etapes';
import Onglets from '@/components/Onglets';
import Ajout from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import FormAdmin from '@/components/FormAdmin';
import { Externe } from '@/components/icones';
import CopierLien from '@/components/studio/CopierLien';
import FormReglages from '@/components/studio/tunnels/FormReglages';
import { ChampsDelai } from '@/components/studio/tunnels/ChampsReglages';
import { bougerEtape, classerTunnel, mettreEnLigne, nouvelleEtape, reglerTunnel, retirerEtape } from '../actions';
import '@/components/studio/tunnels/tunnels.css';
import Retour from '@/components/Retour';

const ONGLETS = ['steps', 'stats', 'settings'] as const;
type P = { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string; jours?: string }> };

export async function generateMetadata({ params }: P) {
  await exigerAdmin();
  return { title: (await lireTunnel((await params).id))?.name ?? 'Funnel' };
}

export default async function FicheTunnel({ params, searchParams }: P) {
  await exigerAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const t = await lireTunnel(id);
  if (!t) notFound();
  const onglet = ONGLETS.includes(sp.onglet as never) ? (sp.onglet as (typeof ONGLETS)[number]) : 'steps';
  const etapes = await lireEtapes(id);
  const ouverte = !t.archived_at && etapes.some((e) => e.published);
  return (
    <>
      <Retour href="/studio/tunnels">Funnels</Retour>
      <div className="entete-page">
        <h1 className="titre-page">{t.name}{t.archived_at ? <span className="badge">Archived</span> : null}</h1>
        {ouverte ? <a href={`/f/${t.slug}`} target="_blank" className="btn">View funnel<Externe size={15} /></a> : null}
      </div>
      <Onglets base={`/studio/tunnels/${id}`} actif={onglet} onglets={[{ id: 'steps', label: 'Steps', compte: etapes.length }, { id: 'stats', label: 'Stats' }, { id: 'settings', label: 'Settings' }]} />
      {onglet === 'steps' ? <Etapes t={t} etapes={etapes} /> : onglet === 'stats' ? <Statistiques t={t} etapes={etapes} jours={Number(sp.jours)} /> : <Reglages t={t} etapes={etapes} />}
    </>
  );
}

async function Etapes({ t, etapes }: { t: Tunnel; etapes: Etape[] }) {
  const vendues = new Set((await q<{ step_id: string }>(`select distinct sp.step_id from step_prices sp join funnel_steps s on s.id = sp.step_id
    join prices p on p.id = sp.price_id join offers o on o.id = p.offer_id
    where s.funnel_id = $1 and sp.role = 'main' and p.archived_at is null and o.archived_at is null`, [t.id])).map((r) => r.step_id));
  const champs = (e: Etape) => ({ id: e.id, tunnel: t.id });
  return (
    <>
      {etapes.length === 0 ? <div className="carte vide"><b>No step yet</b>Add the first page your visitors will see.</div> : (
        <ol className="tn-etapes">
          {etapes.map((e, i) => {
            const aVendre = e.kind === 'checkout' || e.kind === 'upsell' || e.kind === 'downsell';
            const base = `/studio/tunnels/${t.id}/etapes/${e.id}`;
            return (
              <li key={e.id} className="carte tn-etape">
                <form action={bougerEtape} className="fleches">
                  <input type="hidden" name="id" value={e.id} /><input type="hidden" name="tunnel" value={t.id} />
                  <button name="sens" value="haut" disabled={i === 0} aria-label={`Move ${e.name} up`}>↑</button>
                  <button name="sens" value="bas" disabled={i === etapes.length - 1} aria-label={`Move ${e.name} down`}>↓</button>
                </form>
                <div className="t">
                  <div className="tn-titre"><Link href={base}>{e.name}</Link>{e.name === NOMS_GENRE[e.kind] ? null : <span className="badge">{NOMS_GENRE[e.kind]}</span>}{e.published ? null : <span className="badge orange">Not published</span>}{e.draft_at ? <span className="badge">Draft</span> : null}</div>
                  {aVendre && !vendues.has(e.id) ? <Link href={`${base}/reglages?onglet=${e.kind === 'checkout' ? 'prices' : 'offer'}`} className="tn-alerte">Choose the price to sell</Link>
                    : <small>{cheminEtape(t.slug, e.slug)}</small>}
                </div>
                <div className="tn-gestes">
                  <Link href={base} className="btn sm">Edit page</Link>
                  <Link href={`${base}/reglages`} className="btn sm">Settings</Link>
                  <CopierLien valeur={`${siteUrl()}${cheminEtape(t.slug, e.slug)}`} />
                  <form action={mettreEnLigne}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="tunnel" value={t.id} /><input type="hidden" name="publier" value={e.published ? '0' : '1'} /><BoutonEnvoi className="btn discret sm">{e.published ? 'Unpublish' : 'Publish'}</BoutonEnvoi></form>
                  <Confirmer action={retirerEtape} champs={champs(e)} question="Delete this step, its page and its figures?" classe="btn discret sm" />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div style={{ marginTop: 16 }}>
        <Ajout label="Add a step">
          <FormAdmin action={nouvelleEtape} bouton="Add step" enCours="Adding…">
            <input type="hidden" name="id" value={t.id} />
            <div className="grille-2">
              <label className="champ"><span>Kind</span><select className="select" name="kind">{GENRES.map((g) => <option key={g} value={g}>{NOMS_GENRE[g]}</option>)}</select></label>
              <label className="champ"><span>Name</span><input className="input" name="name" maxLength={120} placeholder="Left empty, the kind is used" /></label>
            </div>
          </FormAdmin>
        </Ajout>
      </div>
    </>
  );
}

async function Statistiques({ t, etapes, jours }: { t: Tunnel; etapes: Etape[]; jours: number }) {
  const n = (PERIODES as readonly number[]).includes(jours) ? jours : 30;
  const [total, par] = await Promise.all([chiffresTunnels([t.id], n), chiffresEtapes(t.id, n)]);
  const c = total.get(t.id)!;
  const max = Math.max(1, ...etapes.map((e) => par.get(e.id)?.visiteurs ?? 0));
  return (
    <>
      <nav className="segments" aria-label="Period" style={{ marginBottom: 16 }}>{PERIODES.map((j) => <Link key={j} href={`/studio/tunnels/${t.id}?onglet=stats&jours=${j}`} scroll={false} aria-current={j === n ? 'page' : undefined}>{j} days</Link>)}</nav>
      <div className="tuiles">
        <div className="carte tuile"><small>Visitors</small><b>{c.visiteurs}</b></div>
        <div className="carte tuile"><small>Sign-ups</small><b>{c.inscrits}</b><span>{c.visiteurs ? `${pourcent(Math.min(1, c.inscrits / c.visiteurs))} of visitors` : 'No visitor yet'}</span></div>
        <div className="carte tuile"><small>Sales</small><b>{c.ventes}</b><span>{c.visiteurs ? `${pourcent(Math.min(1, c.ventes / c.visiteurs))} of visitors` : 'No visitor yet'}</span></div>
        <div className="carte tuile"><small>Revenue</small><b>{afficherRevenu(c.revenu)}</b></div>
      </div>
      {etapes.length === 0 ? <div className="carte vide"><b>No step yet</b>Add a step to see its figures.</div> : (
        <div className="carte tableau-boite">
          <table className="tableau tn-table">
            <thead><tr><th>Step</th><th className="nombre">Visitors</th><th className="nombre">Went further</th><th className="nombre">Sign-ups</th><th className="nombre">Sales</th><th className="nombre">Revenue</th></tr></thead>
            <tbody>
              {etapes.map((e, i) => {
                const x = par.get(e.id);
                const dernier = i === etapes.length - 1;
                return (
                  <tr key={e.id}>
                    <td className="tn-nom"><b>{e.name}</b><div className="barre"><i style={{ width: `${((x?.visiteurs ?? 0) / max) * 100}%` }} /></div></td>
                    <td className="nombre">{x?.visiteurs ?? 0}</td>
                    <td className="nombre">{dernier || !x?.visiteurs ? '—' : pourcent(x.passes / x.visiteurs)}</td>
                    <td className="nombre">{x?.inscrits ?? 0}</td><td className="nombre">{x?.ventes ?? 0}</td><td className="nombre">{afficherRevenu(x?.revenu ?? [])}</td>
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

function Reglages({ t, etapes }: { t: Tunnel; etapes: Etape[] }) {
  const d = t.settings?.deadline ?? null;
  return (
    <div className="tn-colonne">
      <div className="carte pad">
        <FormReglages action={reglerTunnel} champs={{ id: t.id }}>
          <label className="champ"><span>Name</span><input className="input" name="name" defaultValue={t.name} maxLength={120} required /></label>
          <label className="champ"><span>Address</span><input className="input" name="slug" defaultValue={t.slug} maxLength={60} required /><small>{siteUrl()}/f/{t.slug}. Links already shared stop working if you change it.</small></label>
          <ChampsDelai actif={!!d} jours={d?.days ?? 7} etape={d && etapes.some((e) => e.id === d.redirect_step) ? d.redirect_step : ''} etapes={etapes.map((e) => ({ id: e.id, nom: e.name }))} />
        </FormReglages>
      </div>
      <form action={classerTunnel} className="tn-archive">
        <input type="hidden" name="id" value={t.id} /><input type="hidden" name="archiver" value={t.archived_at ? '0' : '1'} />
        <span>{t.archived_at ? 'This funnel is archived: its pages are closed.' : 'Archiving closes the pages of this funnel. Its figures are kept.'}</span>
        <BoutonEnvoi className="btn sm">{t.archived_at ? 'Restore' : 'Archive'}</BoutonEnvoi>
      </form>
    </div>
  );
}
