import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { siteUrl } from '@/lib/config';
import { dateCourte, initiales } from '@/lib/format';
import { montant } from '@/lib/studio/argent';
import { estEfface, nomMontre } from '@/lib/studio/contacts';
import { listeAffilies } from '@/lib/studio/affiliation/affilies';
import { dus, etatCommission } from '@/lib/studio/affiliation/commissions';
import { lireProgramme } from '@/lib/studio/affiliation/programme';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Ajout from '@/components/Ajout';
import Confirmer from '@/components/Confirmer';
import CopierLien from '@/components/studio/CopierLien';
import Personne from '@/components/studio/Personne';
import { ajouterAffilie, annulerCommission, changerStatut, enregistrerProgramme, marquerVerse } from './actions';
import '../contacts/contacts.css';

export const metadata = { title: 'Affiliates' };
const STATUT: Record<string, [string, string]> = { pending: ['Waiting', 'orange'], active: ['Active', 'vert'], blocked: ['Blocked', 'rouge'] };
const FILTRES: [string, string][] = [['', 'All'], ['pending', 'Waiting'], ['active', 'Active'], ['blocked', 'Blocked']];

export default async function Affilies({ searchParams }: { searchParams: Promise<{ onglet?: string; q?: string; statut?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const p = await lireProgramme();
  const onglet = ['affiliates', 'commissions', 'payouts', 'paid', 'program'].includes(sp.onglet ?? '') ? sp.onglet! : p.actif ? 'affiliates' : 'program';
  const [tous, aVerser] = await Promise.all([listeAffilies(), dus()]);
  const attente = tous.filter((a) => a.status === 'pending').length;
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Affiliates</h1>{p.actif ? <div className="ligne"><span className="small muted">{siteUrl()}/affiliation</span><CopierLien valeur={`${siteUrl()}/affiliation`} label="Copy sign-up page" /></div> : null}</div>
      <Onglets base="/studio/affilies" actif={onglet} onglets={[
        { id: 'affiliates', label: 'Affiliates', compte: tous.length }, { id: 'commissions', label: 'Commissions' }, { id: 'payouts', label: 'To pay', compte: aVerser.length }, { id: 'paid', label: 'Paid' }, { id: 'program', label: 'Program' },
      ]} />
      {onglet === 'affiliates' ? <Liste sp={sp} attente={attente} /> : onglet === 'commissions' ? <Commissions /> : onglet === 'payouts' ? <AVerser aVerser={aVerser} /> : onglet === 'paid' ? <Verses /> : (
        <div className="carte pad" style={{ maxWidth: 640 }}>
          <FormAdmin action={enregistrerProgramme}>
            <label className="case"><input type="checkbox" name="actif" defaultChecked={p.actif} /><span>Program open</span></label>
            <div className="grille-2">
              <label className="champ"><span>Commission</span><input className="input" name="value" inputMode="decimal" defaultValue={p.commission.value} required /></label>
              <label className="champ"><span>Type</span><select className="select" name="type" defaultValue={p.commission.type}><option value="percent">% of the payment</option><option value="fixed">Fixed amount</option></select></label>
            </div>
            <label className="case"><input type="checkbox" name="recurring" defaultChecked={p.commission.recurring} /><span>Also on subscription renewals</span></label>
            <div className="grille-2">
              <label className="champ"><span>Days a link is remembered</span><input className="input" name="jours_cookie" inputMode="numeric" defaultValue={p.jours_cookie} required /></label>
              <label className="champ"><span>Days before a commission is paid</span><input className="input" name="jours_attente" inputMode="numeric" defaultValue={p.jours_attente} required /><small>Set it longer than your refund period.</small></label>
            </div>
            <label className="case"><input type="checkbox" name="validation" defaultChecked={p.validation} /><span>I accept each new affiliate myself</span></label>
            <label className="champ"><span>Terms <em>(optional)</em></span><textarea className="textarea" name="conditions" defaultValue={p.conditions} maxLength={10000} /></label>
          </FormAdmin>
        </div>
      )}
    </>
  );
}

async function Liste({ sp, attente }: { sp: { q?: string; statut?: string }; attente: number }) {
  const l = await listeAffilies({ texte: sp.q, statut: sp.statut });
  const filtre = Boolean(sp.q || sp.statut);
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <Ajout label="Add an affiliate"><FormAdmin action={ajouterAffilie} bouton="Add affiliate"><label className="champ"><span>Email</span><input className="input" name="email" type="email" required autoFocus /></label>
          <div className="grille-2"><label className="champ"><span>First name</span><input className="input" name="first_name" maxLength={80} /></label><label className="champ"><span>Last name</span><input className="input" name="last_name" maxLength={80} /></label></div></FormAdmin></Ajout>
      </div>
      {l.length > 0 || filtre ? (
        <form className="barre-filtres" action="/studio/affilies">
          <input type="hidden" name="onglet" value="affiliates" />{sp.statut ? <input type="hidden" name="statut" value={sp.statut} /> : null}
          <input className="input" type="search" name="q" defaultValue={sp.q} placeholder="Search an affiliate" aria-label="Search" /><button className="btn">Search</button>
          <div className="segments fin">{FILTRES.map(([v, t]) => <Link key={v} href={`/studio/affilies?onglet=affiliates${v ? `&statut=${v}` : ''}`} aria-current={(sp.statut ?? '') === v ? 'page' : undefined}>{t}{v === 'pending' && attente ? ` ${attente}` : ''}</Link>)}</div>
        </form>
      ) : null}
      {l.length === 0 ? <div className="carte vide">{filtre ? <><b>No one matches</b><Link className="lien" href="/studio/affilies?onglet=affiliates">Show everyone</Link></> : <><b>No affiliates yet</b>Share your sign-up page, or add someone by hand.</>}</div> : (
        <div className="carte tableau-boite"><table className="tableau">
          <thead><tr><th>Affiliate</th><th>Status</th><th className="nombre tel-non">Visits</th><th className="nombre tel-non">Contacts</th><th className="nombre tel-non">Sales</th><th className="nombre tel-non">Earned</th><th className="gestes" /></tr></thead>
          <tbody>{l.map((a) => (
            <tr key={a.id}>
              <td><div className="qui"><span className="avatar" aria-hidden="true">{initiales(a.nom, a.email ?? a.code)}</span><Link href={`/studio/contacts/${a.contact_id}`}><b>{a.nom ?? a.email}</b><small>/a/{a.code}</small></Link></div></td>
              <td><span className={`badge ${STATUT[a.status][1]}`}>{STATUT[a.status][0]}</span></td>
              <td className="nombre tel-non">{a.clics}</td><td className="nombre tel-non">{a.contacts}</td><td className="nombre tel-non">{a.ventes}</td>
              <td className="nombre tel-non">{a.gains.length ? a.gains.map((g) => montant(Number(g.cents), g.currency)).join(' + ') : '—'}</td>
              <td className="nombre gestes">{a.status === 'active' ? <Confirmer action={changerStatut} champs={{ id: a.id, vers: 'blocked' }} label="Block" question="Stop their links and commissions?" enCours="Blocking…" classe="btn discret sm" />
                : <form action={changerStatut}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="vers" value="active" /><BoutonEnvoi className="btn sm">{a.status === 'pending' ? 'Accept' : 'Unblock'}</BoutonEnvoi></form>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

async function Commissions() {
  const l = await q<{ id: string; sale_id: string; number: string; amount_cents: number; currency: string; status: string; available_at: string; created_at: string; contact_id: string; nom: string | null; adjusts: string | null }>(
    `select k.id, k.sale_id, s.number, k.amount_cents, k.currency, k.status, k.available_at, k.created_at, k.adjusts, c.id as contact_id,
       coalesce(nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), ''), c.email) as nom
     from commissions k join sales s on s.id = k.sale_id join affiliates a on a.id = k.affiliate_id join contacts c on c.id = a.contact_id order by k.created_at desc limit 300`);
  if (l.length === 0) return <div className="carte vide"><b>No commissions yet</b>Each sale brought by an affiliate shows here.</div>;
  return (
    <div className="carte tableau-boite"><table className="tableau">
      <thead><tr><th className="tel-non">Date</th><th>Affiliate</th><th className="tel-non">Order</th><th className="nombre">Commission</th><th className="tel-non">Status</th><th className="gestes" /></tr></thead>
      <tbody>{l.map((c) => { const [t, k] = etatCommission(c); return (
        <tr key={c.id}><td className="small tel-non">{dateCourte(c.created_at)}</td><td><Personne classe="lien" id={c.contact_id} nom={c.nom} email={c.nom} /><div className="small muted tel-oui">{t}</div></td><td className="tel-non"><Link className="lien" href={`/studio/ventes/${c.sale_id}`}>#{c.number}</Link>{c.adjusts ? <span className="small muted"> refund</span> : null}</td>
          <td className="nombre">{montant(Number(c.amount_cents), c.currency)}</td><td className="tel-non"><span className={`badge ${k}`}>{t}</span></td>
          <td className="nombre gestes">{['pending', 'approved'].includes(c.status) && Number(c.amount_cents) > 0 ? <Confirmer action={annulerCommission} champs={{ id: c.id }} label="Cancel" question="Cancel this commission?" oui="Yes, cancel" enCours="Canceling…" classe="btn discret sm" /> : null}</td></tr>
      ); })}</tbody>
    </table></div>
  );
}

function AVerser({ aVerser }: { aVerser: Awaited<ReturnType<typeof dus>> }) {
  if (aVerser.length === 0) return <div className="carte vide"><b>Nothing to pay</b>Commissions show here once their waiting time is over.</div>;
  return (
    <>
      <div className="carte" style={{ marginBottom: 14 }}>{aVerser.map((d) => (
        <div key={`${d.affiliate_id}${d.currency}`} className="tag-ligne">
          <div className="t">{nomMontre(d.nom, d.email)}<div className="small muted" style={{ fontWeight: 400 }}>{estEfface(d.email) ? '' : `${d.payout_email ?? d.email} · `}{d.nombre} {d.nombre === 1 ? 'commission' : 'commissions'}</div></div>
          <b className="tnum">{montant(d.du, d.currency)}</b>
          <Ajout geste label="Mark as paid" titre={`${montant(d.du, d.currency)} paid to ${nomMontre(d.nom, d.email)}`} carte={false}>
            <FormAdmin action={marquerVerse} bouton="Record payout"><input type="hidden" name="id" value={d.affiliate_id} /><input type="hidden" name="currency" value={d.currency} /><input type="hidden" name="du" value={d.du} /><label className="champ"><span>Reference <em>(optional)</em></span><input className="input" name="note" maxLength={200} /></label></FormAdmin>
          </Ajout>
        </div>
      ))}</div>
      <a className="btn sm" href="/studio/affilies/export">Export as CSV</a>
    </>
  );
}

async function Verses() {
  const faits = await q<{ id: string; amount_cents: number; currency: string; paid_at: string; note: string | null; nom: string | null }>(
    `select p.id, p.amount_cents, p.currency, p.paid_at, p.note, coalesce(nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), ''), c.email) as nom
     from affiliate_payouts p join affiliates a on a.id = p.affiliate_id join contacts c on c.id = a.contact_id order by p.paid_at desc limit 200`);
  if (faits.length === 0) return <div className="carte vide"><b>No payouts yet</b>Each payment you record shows here.</div>;
  return (
    <div className="carte tableau-boite"><table className="tableau"><thead><tr><th>Paid on</th><th>Affiliate</th><th>Reference</th><th className="nombre">Amount</th></tr></thead>
      <tbody>{faits.map((v) => <tr key={v.id}><td>{dateCourte(v.paid_at)}</td><td>{nomMontre(v.nom, v.nom)}</td><td className="small">{v.note ?? '—'}</td><td className="nombre">{montant(Number(v.amount_cents), v.currency)}</td></tr>)}</tbody></table></div>
  );
}
