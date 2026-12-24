import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { ilYa } from '@/lib/format';
import { montant } from '@/lib/studio/argent';
import { nomMontre } from '@/lib/studio/contacts';
import { chiffres, devises, premiersPas, serieRevenu, ventesRecentes, type Jours } from '@/lib/studio/tableau';
import { Coche } from '@/components/icones';
import Onglets from '@/components/Onglets';
import './tableau.css';

export const metadata = { title: 'Dashboard' };

const jourDit = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

function ecart(n: number, avant: number, jours: number): string {
  if (avant === 0) return n === 0 ? `Same as the ${jours} days before` : `None in the ${jours} days before`;
  const p = Math.round(((n - avant) / Math.abs(avant)) * 100);
  return p === 0 ? `Same as the ${jours} days before` : `${p > 0 ? '+' : '−'}${Math.abs(p)}% on the ${jours} days before`;
}

export default async function Tableau({ searchParams }: { searchParams: Promise<{ onglet?: string; jours?: string; devise?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const jours = ([7, 30, 90].includes(Number(sp.jours)) ? Number(sp.jours) : 30) as Jours;
  const [monnaies, recentes, pas] = await Promise.all([devises(), ventesRecentes(), premiersPas()]);
  const devise = monnaies.includes(sp.devise ?? '') ? sp.devise! : monnaies[0];
  const reste = pas.filter((x) => !x.fait).length;
  // Un studio neuf s'ouvre sur les premiers pas ; ensuite, sur les chiffres.
  const connus = ['overview', 'orders', ...(reste ? ['start'] : [])];
  const onglet = connus.includes(sp.onglet ?? '') ? sp.onglet! : recentes.length === 0 && reste > 2 ? 'start' : 'overview';
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Dashboard</h1></div>
      <Onglets base="/studio" actif={onglet} onglets={[{ id: 'overview', label: 'Overview' }, { id: 'orders', label: 'Latest orders' }, ...(reste ? [{ id: 'start', label: 'Get started', compte: reste }] : [])]} />
      {onglet === 'overview' ? <Vue jours={jours} devise={devise} monnaies={monnaies} /> : onglet === 'orders' ? (
        recentes.length === 0 ? <div className="carte vide"><b>No orders yet</b>Your first sale shows here.</div> : (
          <ul className="carte recentes">{recentes.map((v) => <li key={v.id}><Link href={`/studio/ventes/${v.id}`}><b>{nomMontre(v.nom, v.nom)}</b></Link><span className="cents">{montant(v.cents, v.currency)}</span><small>{v.titres}</small><small style={{ textAlign: 'right' }}>{ilYa(v.created_at)}</small></li>)}</ul>
        )
      ) : (
        <><ol className="carte pas">{pas.map((x) => <li key={x.id} className={x.fait ? 'fait' : undefined}><span className="rond">{x.fait ? <Coche size={14} /> : null}</span><div className="t"><b>{x.titre}</b>{x.fait ? null : <small>{x.texte}</small>}</div>{x.fait ? null : x.href.startsWith('https://') ? <a className="btn sm" href={x.href} target="_blank" rel="noopener">{x.bouton}</a> : <Link className="btn sm" href={x.href}>{x.bouton}</Link>}</li>)}</ol>
          <p className="small muted" style={{ marginTop: 14 }}>Coming from systeme.io? <Link className="lien" href="/studio/reprise">Bring your account over</Link></p></>
      )}
    </>
  );
}

async function Vue({ jours, devise, monnaies }: { jours: Jours; devise: string; monnaies: string[] }) {
  const [c, serie] = await Promise.all([chiffres(jours, devise), serieRevenu(jours, devise)]);
  const max = Math.max(...serie.map((x) => x.cents), 0);
  const lien = (j: number, d: string) => `/studio?onglet=overview&jours=${j}${monnaies.length > 1 ? `&devise=${d}` : ''}`;
  return (
    <>
      <div className="ligne" style={{ marginBottom: 16 }}>
        <nav className="segments" aria-label="Period">{[7, 30, 90].map((j) => <Link key={j} href={lien(j, devise)} scroll={false} aria-current={j === jours ? 'page' : undefined}>{j} days</Link>)}</nav>
        {monnaies.length > 1 ? <nav className="segments" aria-label="Currency">{monnaies.map((d) => <Link key={d} href={lien(jours, d)} scroll={false} aria-current={d === devise ? 'page' : undefined}>{d}</Link>)}</nav> : null}
      </div>
      <div className="tuiles">
        <div className="carte tuile"><small>Revenue</small><b>{montant(c.revenu, devise)}</b><span>{ecart(c.revenu, c.revenuAvant, jours)}</span></div>
        <div className="carte tuile"><small>Orders</small><b>{c.commandes}</b><span>{ecart(c.commandes, c.commandesAvant, jours)}</span></div>
        <div className="carte tuile"><small>New contacts</small><b>{c.contacts}</b><span>{ecart(c.contacts, c.contactsAvant, jours)}</span></div>
        <div className="carte tuile"><small>Subscriptions</small><b>{montant(c.mrr, devise)}</b><span>per month, {c.abonnes} {c.abonnes === 1 ? 'subscriber' : 'subscribers'}</span></div>
      </div>
      <div className="carte graph">
        <h2 className="titre-bloc">Revenue {jours === 90 ? 'by week' : 'by day'}</h2>
        <div className="courbe-max">{montant(max, devise)}</div>
        <div className="courbe" role="group" aria-label={`Revenue over the last ${jours} days`}>
          {serie.map((x) => (
            <button key={x.debut} type="button" aria-label={`${jourDit(x.debut)}: ${montant(x.cents, devise)}`}>
              <i style={{ height: x.cents > 0 ? `${Math.max(2, (x.cents / max) * 100)}%` : 0 }} />
              <span><b>{montant(x.cents, devise)}</b>{jours === 90 ? `Week of ${jourDit(x.debut)}` : jourDit(x.debut, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            </button>
          ))}
        </div>
        <div className="courbe-axe"><span>{jourDit(serie[0].debut)}</span><span>{jourDit(serie[Math.floor(serie.length / 2)].debut)}</span><span>{jours === 90 ? jourDit(serie[serie.length - 1].debut) : 'Today'}</span></div>
      </div>
    </>
  );
}
