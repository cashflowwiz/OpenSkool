// Une automatisation : son fil, les personnes qui y passent, ses réglages.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { dateHeure, ilYa } from '@/lib/format';
import { estUuid } from '@/lib/studio/automatisations/modele';
import { phraseStatut } from '@/lib/studio/automatisations/phrases';
import { choix, comptesPersonnes, lireAutomatisation, parcours, parEtape, personnes, type Automatisation, type FiltrePersonnes, type Personne } from '@/lib/studio/automatisations/donnees';
import Confirmer from '@/components/Confirmer';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import Editeur from '@/components/studio/automatisations/Editeur';
import Interrupteur from '@/components/studio/automatisations/Interrupteur';
import { arreterToutLeMonde, dupliquer, enregistrerReglages, sortirPersonne, supprimer } from '../actions';
import '@/components/studio/automatisations/automatisations.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Automation' };
export const maxDuration = 60;

type Params = { onglet?: string; vue?: string; page?: string; run?: string };
const ONGLETS = ['workflow', 'people', 'settings'] as const;
const VUES: { id: FiltrePersonnes; label: string }[] = [{ id: 'progress', label: 'In progress' }, { id: 'finished', label: 'Finished' }, { id: 'stopped', label: 'Stopped' }, { id: 'tests', label: 'Tests' }];

export default async function PageAutomatisation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const u = await exigerAdmin();
  const [{ id }, sp] = [await params, await searchParams];
  const a = estUuid(id) ? await lireAutomatisation(id) : null;
  if (!a) notFound();
  const onglet = ONGLETS.find((o) => o === sp.onglet) ?? 'workflow';
  const comptes = await comptesPersonnes(id);
  const base = `/studio/automatisations/${id}`;
  return (
    <>
      <div className="entete-page" style={{ marginBottom: 14 }}>
        <div>
          <Retour href="/studio/automatisations">Automations</Retour>
          <h1 className="titre-page">{a.name} <span className={`badge ${a.active ? 'vert' : ''}`} style={{ verticalAlign: 'middle' }}>{a.active ? 'On' : 'Off'}</span></h1>
        </div>
        {onglet === 'workflow' ? null : <Interrupteur id={id} active={a.active} nom={a.name} className="btn" />}
      </div>
      <Onglets base={base} actif={onglet} onglets={[{ id: 'workflow', label: 'Workflow' }, { id: 'people', label: 'People', compte: comptes.progress }, { id: 'settings', label: 'Settings' }]} />
      {onglet === 'workflow' ? (
        <Editeur key={a.id} automatisation={{ id, active: a.active, version: a.version, triggers: a.triggers, steps: a.steps }} choix={await choix()} compte={await parEtape(id)} fuseau={fuseau()} emailEquipe={u.email} />
      ) : null}
      {onglet === 'people' ? <Personnes a={a} base={base} sp={sp} comptes={comptes} /> : null}
      {onglet === 'settings' ? <Reglages a={a} /> : null}
    </>
  );
}

function quandEtPourquoi(p: Personne, active: boolean): string {
  if (p.status === 'done') return p.raison ?? 'Reached the end';
  if (p.status === 'stopped' || p.status === 'failed') return p.raison ?? 'Stopped';
  if (!active && !p.essai) return 'Paused';
  if (p.enReprise) return `The last try failed. Next one ${dateHeure(p.reprise)}`;
  if (p.attendEvenement) return p.reprise ? `Until it happens, or ${dateHeure(p.reprise)}` : 'Until it happens';
  return p.reprise ? `Until ${dateHeure(p.reprise)}` : 'Moving on';
}

async function Personnes({ a, base, sp, comptes }: { a: Automatisation; base: string; sp: Params; comptes: Record<FiltrePersonnes, number> }) {
  const vue = VUES.find((v) => v.id === sp.vue)?.id ?? 'progress';
  const page = Math.min(Math.max(1, Math.floor(Number(sp.page)) || 1), 10_000);
  const c = await choix();
  const [{ lignes, suite }, chemin] = [await personnes(a, vue, page, c), estUuid(sp.run) ? await parcours(a, sp.run, c) : null];
  const lien = (o: { page?: number; run?: string }) => `${base}?onglet=people&vue=${vue}&page=${o.page ?? page}${o.run ? `&run=${o.run}` : ''}`;
  return (
    <>
      <div className="auto-filtres">
        <nav className="segments" aria-label="Show">
          {VUES.filter((v) => v.id !== 'tests' || comptes.tests > 0 || vue === 'tests').map((v) => <Link key={v.id} href={`${base}?onglet=people&vue=${v.id}`} aria-current={v.id === vue ? 'page' : undefined}>{v.label}{comptes[v.id] ? ` ${comptes[v.id]}` : ''}</Link>)}
        </nav>
        {vue === 'progress' && comptes.progress > 0 ? <Confirmer action={arreterToutLeMonde} champs={{ id: a.id }} label="Stop everyone" question={`Take ${comptes.progress === 1 ? 'this person' : `all ${comptes.progress} people`} out for good?`} oui="Stop everyone" enCours="Stopping…" classe="btn sm" /> : null}
      </div>
      {vue === 'progress' && !a.active && comptes.progress > 0 ? <p className="message info" style={{ marginBottom: 14 }}>This automation is off: people wait where they are until you turn it on again.</p> : null}
      {chemin ? (
        <section className="carte pad auto-chemin" aria-label={`Steps of ${chemin.nom}`}>
          <div className="auto-chemin-tete"><b>{chemin.nom}</b><Link className="btn discret sm" href={lien({})} scroll={false}>Close</Link></div>
          {chemin.etapes.length ? (
            <ol className="auto-parcours">{chemin.etapes.map((e) => <li key={e.id}><b>{e.titre}</b><small>{phraseStatut(e.statut, e.detail)} · {dateHeure(e.quand)}</small></li>)}</ol>
          ) : <p className="muted">No step yet.</p>}
        </section>
      ) : null}
      {lignes.length ? (
        <div className="carte auto-liste">
          {lignes.map((p) => (
            <div key={p.id} className="auto-personne">
              <div><Link href={`/studio/contacts/${p.contact_id}`}><b>{p.nom}</b></Link>{p.email && p.email !== p.nom ? <small>{p.email}</small> : null}</div>
              <div>{p.status === 'done' && !p.raison ? 'Finished' : p.ou || 'Not started'}<small>{quandEtPourquoi(p, a.active)}</small></div>
              <div><small>{vue === 'progress' ? `Got here ${ilYa(p.depuis)}` : `${vue === 'tests' ? 'Tested' : 'Left'} ${ilYa(p.depuis)}`}</small><small>Entered {dateHeure(p.debut)}</small></div>
              <div className="fin">
                <Link className="btn sm" href={lien({ run: p.id })} scroll={false}>Steps</Link>
                {vue === 'progress' ? <Confirmer action={sortirPersonne} champs={{ id: p.id }} label="Take out" question="Take this person out?" oui="Take out" enCours="Taking out…" classe="btn discret sm" /> : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="carte vide"><b>{{ progress: 'Nobody in it right now', finished: 'Nobody has finished yet', stopped: 'Nobody was stopped', tests: 'No test yet' }[vue]}</b>{vue === 'progress' ? (a.active ? 'People appear here as soon as a trigger brings them in.' : 'Turn it on to let people in.') : null}</div>
      )}
      {page > 1 || suite ? (
        <div className="auto-pages">
          {page > 1 ? <Link className="btn sm" href={lien({ page: page - 1 })}>Previous</Link> : null}
          {suite ? <Link className="btn sm" href={lien({ page: page + 1 })}>Next</Link> : null}
        </div>
      ) : null}
    </>
  );
}

function Reglages({ a }: { a: Automatisation }) {
  return (
    <div className="auto-reglages">
      <div className="carte pad">
        <FormAdmin action={enregistrerReglages}>
          <input type="hidden" name="id" value={a.id} />
          <label className="champ"><span>Name</span><input className="input" name="name" required maxLength={120} defaultValue={a.name} /></label>
          <label className="case"><input type="checkbox" name="reentry" defaultChecked={a.reentry} /><span>Let people come back in after they’ve left, each time a trigger happens again</span></label>
        </FormAdmin>
      </div>
      <div className="auto-bas">
        <form action={dupliquer}><input type="hidden" name="id" value={a.id} /><BoutonEnvoi className="btn sm">Duplicate</BoutonEnvoi></form>
        <Confirmer action={supprimer} champs={{ id: a.id }} question="Delete this automation and everyone’s progress in it?" classe="btn discret sm" />
      </div>
    </div>
  );
}
