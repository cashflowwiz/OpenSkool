// Les automatisations du studio, et les webhooks sortants, en deux onglets.
import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { ilYa } from '@/lib/format';
import { EVENEMENTS, type TypeEvenement } from '@/lib/studio/evenements';
import { DECLENCHEURS, FAMILLES, type TypeDeclencheur } from '@/lib/studio/automatisations/modele';
import { MODELES } from '@/lib/studio/automatisations/modeles';
import { listeAutomatisations } from '@/lib/studio/automatisations/donnees';
import { listeWebhooks, type Livraison } from '@/lib/studio/webhooks/webhooks';
import Ajout from '@/components/Ajout';
import Onglets from '@/components/Onglets';
import Interrupteur from '@/components/studio/automatisations/Interrupteur';
import NouvelleAutomatisation from '@/components/studio/automatisations/NouvelleAutomatisation';
import { CarteWebhook, NouveauWebhook, type GroupeEvenements } from '@/components/studio/automatisations/Webhooks';
import '@/components/studio/automatisations/automatisations.css';

export const metadata = { title: 'Automations' };
export const maxDuration = 60;

export default async function Automatisations({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const onglet = (await searchParams).onglet === 'webhooks' ? 'webhooks' : 'automations';
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Automations</h1></div>
      <Onglets base="/studio/automatisations" actif={onglet} onglets={[{ id: 'automations', label: 'Automations' }, { id: 'webhooks', label: 'Webhooks' }]} />
      {onglet === 'automations' ? <Liste /> : <Webhooks />}
    </>
  );
}

async function Liste() {
  const liste = await listeAutomatisations();
  const ajout = <Ajout label="New automation"><NouvelleAutomatisation modeles={MODELES.map(({ id, nom, description }) => ({ id, nom, description }))} /></Ajout>;
  if (!liste.length) {
    return <><div className="carte vide"><b>No automation yet</b>Welcome new contacts, follow up on a purchase or recover a failed payment, without lifting a finger.</div><div className="auto-tete" style={{ marginTop: 16 }}>{ajout}</div></>;
  }
  return (
    <>
      <div className="auto-tete">{ajout}</div>
      <div className="carte auto-liste">
        <div className="auto-ligne entete"><span>Automation</span><span>State</span><span className="n">In progress</span><span className="n">Finished</span><span className="fin" /></div>
        {liste.map((a) => (
          <div key={a.id} className="auto-ligne">
            <div className="t">
              <Link href={`/studio/automatisations/${a.id}`}><b>{a.name}</b></Link>
              <small>{a.declencheurs.length ? a.declencheurs.join(', or ') : 'No trigger yet'}</small>
            </div>
            <span className="etat"><span className={`badge ${a.aCorriger ? 'rouge' : a.active ? 'vert' : ''}`}>{a.aCorriger ? 'To fix' : a.active ? 'On' : 'Off'}</span></span>
            <span className="n">{a.en_cours}<span> in progress</span></span>
            <span className="n">{a.termines}<span> finished</span></span>
            <div className="fin"><Interrupteur id={a.id} active={a.active} nom={a.name} /></div>
          </div>
        ))}
      </div>
    </>
  );
}

// Les événements à choisir, rangés comme les déclencheurs. Les notes de l'équipe ne sortent pas.
function groupes(): GroupeEvenements[] {
  const types = (Object.keys(EVENEMENTS) as TypeEvenement[]).filter((t) => t !== 'note.added');
  const famille = (t: TypeEvenement) => DECLENCHEURS[t as TypeDeclencheur]?.famille ?? 'Contacts';
  return FAMILLES.map((f) => ({ famille: f, evenements: types.filter((t) => famille(t) === f).map((t) => ({ type: t, label: EVENEMENTS[t].label })) }));
}

const nomEvenement = (t: string) => (t === 'test' ? 'Test' : EVENEMENTS[t as TypeEvenement]?.label ?? t);
function etat(l: Livraison): { mot: string; ton: string; detail: string } {
  const quand = ilYa(l.last_at ?? l.created_at);
  if (l.status === 'delivered') return { mot: 'Delivered', ton: 'vert', detail: `Answered ${l.http_status}, ${quand}` };
  if (l.status === 'failed') return { mot: 'Failed', ton: 'rouge', detail: `${l.error ?? 'No answer.'} ${l.attempts > 1 ? `Given up after ${l.attempts} tries, ${quand}` : quand}` };
  if (l.status === 'retrying') return { mot: 'Trying again', ton: 'orange', detail: `${l.error ?? ''} ${l.attempts} ${l.attempts === 1 ? 'try' : 'tries'} so far, ${quand}`.trim() };
  return { mot: 'Sending', ton: '', detail: quand };
}

async function Webhooks() {
  const liste = await listeWebhooks();
  const g = groupes();
  return (
    <>
      {liste.length ? null : <div className="carte vide" style={{ marginBottom: 16 }}><b>No webhook yet</b>Send what happens here to another tool, as it happens: add the URL it gave you.</div>}
      <Ajout label="Add a webhook"><NouveauWebhook groupes={g} /></Ajout>
      <div className="webhooks">
        {liste.map((w) => {
          const noms = w.events.map(nomEvenement);
          return (
            <CarteWebhook key={w.id} groupes={g} w={{
              id: w.id, url: w.url, events: w.events, active: w.active,
              noms: noms.length > 4 ? `${noms.slice(0, 3).join(', ')} and ${noms.length - 3} more` : noms.join(', '),
              etat: w.livraisons[0] ? etat(w.livraisons[0]) : null,
              livraisons: w.livraisons.map((l) => { const e = etat(l); return { id: l.id, nom: nomEvenement(l.type), quand: ilYa(l.created_at), etat: `${e.mot}${l.status === 'delivered' ? ` (${l.http_status})` : l.error ? `: ${l.error}` : ''}` }; }),
            }} />
          );
        })}
      </div>
    </>
  );
}
