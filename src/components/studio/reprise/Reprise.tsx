// Quitter systeme.io avec son compte : la clé et ce qu'on reprend, la lecture, l'aperçu, l'écriture, puis le bilan. Un
// seul état à l'écran à la fois ; le travail avance dans les tâches différées, page ouverte ou non.
import Link from 'next/link';
import { siteDemo } from '@/lib/config';
import { studioOuvert } from '@/lib/outils';
import { reglagePose } from '@/lib/reglages';
import { avancement, bilan, type Bilan, type LigneBilan, type Manque } from '@/lib/studio/reprise/bilan';
import { commencerReprise, confirmerReprise, continuerReprise, interrompreReprise, oublierCle } from '@/lib/studio/reprise/gestes';
import { enCours, dernierPassage, type Passage } from '@/lib/studio/reprise/moteur';
import { ABSENTS, ARRETS, CHAPITRES, LISTE_CHAPITRES, type Chapitre } from '@/lib/studio/reprise/phrases';
import { bientot, passentSeules } from '@/lib/studio/taches';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import { Relecture } from '@/components/Discussion';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import Retour from '@/components/Retour';
import './reprise.css';

const nb = (n: number) => n.toLocaleString('en-US');
const PAGE_DES_CLES = 'https://systeme.io/dashboard/profile/public-api-settings';

export default async function Reprise({ base, sp }: { base: '/studio/reprise' | '/admin/reprise'; sp: { onglet?: string; r?: string; nouveau?: string } }) {
  const p = await dernierPassage();
  const fini = !p || p.status === 'done' || p.status === 'stopped';
  const Cadre = base === '/admin/reprise' ? CadreAdmin : CadreStudio;
  if (!p || p.error === 'abandon' || (fini && sp.nouveau)) return <Cadre><Depart /></Cadre>;
  if (p.status === 'reading' || p.status === 'writing') return <Cadre><EnRoute p={p} /></Cadre>;
  if (p.status === 'stopped') return <Cadre><Arrete p={p} base={base} /></Cadre>;
  const b = await bilan(p);
  return (
    <Cadre geste={p.status === 'ready' ? (
      <div className="ligne">
        <Confirmer action={interrompreReprise} champs={{ id: p.id }} label="Cancel" question="Forget what was read?" oui="Yes, cancel" classe="btn discret" />
        <form action={confirmerReprise}><input type="hidden" name="id" value={p.id} /><BoutonEnvoi enCours="Starting…" disabled={!b.chapitres.some((c) => c.lignes.length)}>Bring it over</BoutonEnvoi></form>
      </div>
    ) : <Link className="btn" href={`${base}?nouveau=1`}>Import again</Link>}>
      <Rapport p={p} b={b} base={base} onglet={sp.onglet} partie={sp.r} />
    </Cadre>
  );
}

interface Contenu { geste?: React.ReactNode; children: React.ReactNode }
const CadreStudio = (c: Contenu) => <><Retour href="/studio/reglages?onglet=connections">Settings</Retour><Page {...c} /></>;
const CadreAdmin = (c: Contenu) => <><Retour href="/admin?onglet=integrations&r=reprise">Integrations</Retour><Page {...c} /></>;
function Page({ geste, children }: Contenu) {
  return <><div className="entete-page"><h1 className="titre-page">Move from systeme.io</h1>{geste}</div>{children}</>;
}

// ── La clé et les choix ─────────────────────────────────────────────────────────────────────────────────────
function ChampCle({ posee }: { posee: boolean }) {
  return (
    <label className="champ"><span>Your systeme.io key</span>
      <input className="input" name="cle" type="password" autoComplete="off" spellCheck={false} maxLength={400} placeholder={posee ? 'Saved' : ''} />
      <small>Create an API key in systeme.io, in your profile settings, under <a className="lien" href={PAGE_DES_CLES} target="_blank" rel="noopener noreferrer">MCP &amp; API keys</a>.</small></label>
  );
}
async function Depart() {
  const [posee, tout] = await Promise.all([reglagePose('SYSTEME_IO_API_KEY'), studioOuvert()]);
  if (siteDemo()) return <div className="carte vide"><b>This is a demo</b>On your own site, you paste the key of your systeme.io account here, and everything it can share comes over.</div>;
  const chapitres = tout ? LISTE_CHAPITRES : (['courses'] as Chapitre[]);
  return (
    <div className="reprise-depart">
      <div className="carte pad">
        <FormAdmin action={commencerReprise} bouton="Read my account" enCours="Checking the key…">
          <ChampCle posee={posee} />
          <fieldset className="champ reprise-choix"><legend>What to bring over</legend>
            {chapitres.map((c) => <label key={c} className="case"><input type="checkbox" name="chapitre" value={c} defaultChecked /><span><b>{CHAPITRES[c].nom}</b><small>{CHAPITRES[c].detail}</small></span></label>)}
          </fieldset>
          <label className="case"><input type="checkbox" name="accord_emails" /><span>These people agreed to receive emails from me.</span></label>
          {tout ? <label className="case"><input type="checkbox" name="accord_pages" /><span>These pages are mine, and can be read at their public address.</span></label> : null}
          <p className="small muted">Nothing changes in your systeme.io account. You see what comes over before it’s added here.</p>
        </FormAdmin>
      </div>
      <Cle posee={posee} />
    </div>
  );
}
function Cle({ posee }: { posee: boolean }) {
  if (!posee || process.env.SYSTEME_IO_API_KEY?.trim()) return null;
  return <div className="reprise-cle"><span className="small muted">Your systeme.io key is saved, encrypted.</span><Confirmer action={oublierCle} champs={{}} label="Remove it" question="Remove the key?" oui="Remove" classe="btn discret sm" /></div>;
}

// ── Pendant ─────────────────────────────────────────────────────────────────────────────────────────────────
async function EnRoute({ p }: { p: Passage }) {
  // Sur un hébergeur sans processus permanent, regarder la page fait aussi avancer le travail.
  bientot();
  const lit = p.status === 'reading';
  const [b, a] = await Promise.all([bilan(p), lit ? null : avancement(p.id)]);
  const minutes = p.resume_at ? Math.ceil((new Date(p.resume_at).getTime() - Date.now()) / 60_000) : 0;
  const part = a && a.total ? Math.round((a.faits / a.total) * 100) : 0;
  return (
    <div className="carte pad reprise-route">
      <Relecture secondes={3} />
      <h2 className="titre-bloc">{lit ? 'Reading your account' : 'Adding everything here'}</h2>
      <p className="muted" role="status">
        {minutes > 0 && lit ? `systeme.io limits how fast an account can be read. It goes on in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.` : lit ? enCours(p) : `${nb(a!.faits)} of ${nb(a!.total)}`}
      </p>
      {lit ? null : <div className="reprise-jauge" role="progressbar" aria-valuenow={part} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${part}%` }} /></div>}
      {lit ? <ul className="reprise-lu">{b.chapitres.flatMap((c) => c.lignes).filter((l) => l.sorte !== 'field').map((l) => <li key={l.sorte}><b>{nb(l.lus)}</b> {l.nom}</li>)}</ul> : null}
      <div className="reprise-cle">
        <span className="small muted">{passentSeules() ? 'You can close this page, it keeps going.' : 'Keep this page open until it’s done.'}</span>
        <Confirmer action={interrompreReprise} champs={{ id: p.id }} label={lit ? 'Cancel' : 'Stop'} question={lit ? 'Forget what was read?' : 'What’s already here stays. Stop?'} oui={lit ? 'Yes, cancel' : 'Yes, stop'} classe="btn discret sm" />
      </div>
    </div>
  );
}

function Arrete({ p, base }: { p: Passage; base: string }) {
  const { titre, aide } = ARRETS[p.error ?? 'pause'];
  const cle = p.error === 'cle_refusee' || p.error === 'cle_absente';
  return (
    <div className="carte pad reprise-route">
      <FormAdmin action={continuerReprise} bouton="Continue" enCours="One moment…" autres={<Link className="btn discret" href={`${base}?nouveau=1`}>Start over</Link>}>
        <div><h2 className="titre-bloc">{titre}</h2><p className="muted">{aide}</p></div>
        {cle ? <ChampCle posee={false} /> : null}
      </FormAdmin>
    </div>
  );
}

// ── L'aperçu et le bilan ────────────────────────────────────────────────────────────────────────────────────
function Rapport({ p, b, base, onglet, partie }: { p: Passage; b: Bilan; base: string; onglet?: string; partie?: string }) {
  const avant = p.status === 'ready';
  const points = b.manques.reduce((n, c) => n + c.manques.length, 0) + b.refus.length + b.ecarts.length;
  const actif = ['check', 'there'].includes(onglet ?? '') ? onglet! : 'here';
  const ouverte = b.manques.find((c) => c.chapitre === partie) ?? b.manques[0];
  const absents = ABSENTS.filter((a) => a.chapitre === null || p.choices.chapters.includes(a.chapitre));
  return (
    <>
      <Onglets base={base} actif={actif} onglets={[{ id: 'here', label: avant ? 'Coming over' : 'Here now' }, { id: 'check', label: 'To check', compte: points }, { id: 'there', label: 'Stays there' }]} />
      {actif === 'here' ? (
        <>
          <p className="message info reprise-mot">{avant ? 'Nothing has been added yet.' : direHorsLigne(p)}</p>
          <div className="carte reprise-bilan"><ul>{b.chapitres.flatMap((c) => (c.lignes.length ? c.lignes.map((l) => <Ligne key={l.sorte} l={l} avant={avant} />)
            : [<li key={c.chapitre}><span>{CHAPITRES[c.chapitre].nom}</span><small>{c.refuse ? 'Couldn’t be read' : 'None in this account'}</small></li>]))}</ul></div>
        </>
      ) : actif === 'check' ? (
        points === 0 ? <div className="carte vide"><b>Nothing to check</b>Everything that was read {avant ? 'can come over as it is' : 'came over as it was'}.</div> : (
          <>
            {b.refus.length ? <p className="message info reprise-mot">systeme.io didn’t show these parts: {b.refus.join(', ')}. Check what this key can read there, then import again.</p> : null}
            {b.ecarts.length ? <p className="message info reprise-mot">systeme.io gave these details in a way we don’t know, so they may be missing here: {b.ecarts.join(', ')}. Compare them with your account.</p> : null}
            {b.manques.length > 1 ? <Onglets base={base} extra="onglet=check" param="r" actif={ouverte.chapitre} onglets={b.manques.map((c) => ({ id: c.chapitre, label: CHAPITRES[c.chapitre].nom, compte: c.manques.length }))} /> : null}
            {ouverte ? <div className="carte reprise-bilan">{ouverte.manques.map((m) => <Point key={m.code} m={m} />)}</div> : null}
          </>
        )
      ) : (
        <div className="carte reprise-bilan">
          {b.fichiers.length ? (
            <div className="reprise-point"><b>Files you uploaded</b><p>Download them before you close your systeme.io account, then add them to their lesson or offer.</p>
              <ul className="reprise-noms">{b.fichiers.map((f) => <li key={f.url}><a className="lien" href={f.url} target="_blank" rel="noopener noreferrer">{f.nom}</a></li>)}
                {b.autresFichiers > 0 ? <li className="faint">and {nb(b.autresFichiers)} more</li> : null}</ul></div>
          ) : null}
          {absents.map((a) => <div key={a.titre} className="reprise-point"><b>{a.titre}</b><p>{a.aide}</p></div>)}
        </div>
      )}
      {avant ? null : <PiedCle />}
    </>
  );
}
async function PiedCle() { return <Cle posee={await reglagePose('SYSTEME_IO_API_KEY')} />; }

function direHorsLigne(p: Passage): string {
  const c = p.choices.chapters, offline = [c.includes('courses') ? 'Courses' : null, c.includes('funnels') ? 'pages' : null].filter(Boolean).join(' and ');
  const phrases = [offline ? `${offline[0].toUpperCase()}${offline.slice(1)} are offline until you publish them.` : null, c.includes('rules') ? 'Automations are off until you turn them on.' : null].filter(Boolean);
  return phrases.length ? phrases.join(' ') : 'Nobody received an email.';
}

function Ligne({ l, avant }: { l: LigneBilan; avant: boolean }) {
  const neufs = avant ? l.lus - l.deja - l.laisses : l.crees;
  const suite = [neufs ? `${nb(neufs)} ${avant ? 'new' : 'added'}` : null, l.deja ? `${nb(l.deja)} already here` : null, l.laisses ? `${nb(l.laisses)} left out` : null].filter(Boolean);
  return <li><span><b>{nb(l.lus)}</b> {avant ? l.nom : <Link className="lien" href={l.ou}>{l.nom}</Link>}</span><small>{suite.join(' · ')}</small></li>;
}

function Point({ m }: { m: Manque }) {
  const liste = (
    <ul className="reprise-noms">{m.details.map((d, i) => <li key={i}>{d.lien ? <Link className="lien" href={d.lien}>{d.texte}</Link> : d.texte}</li>)}
      {m.details.length >= 100 && m.n > m.details.length ? <li className="faint">and {nb(m.n - m.details.length)} more</li> : null}</ul>
  );
  return (
    <div className="reprise-point">
      <b>{m.titre} <span className="badge">{nb(m.n)}</span></b><p>{m.aide}</p>
      {m.details.length === 0 ? null : m.details.length <= 3 ? liste : <details><summary>Show them</summary>{liste}</details>}
    </div>
  );
}
