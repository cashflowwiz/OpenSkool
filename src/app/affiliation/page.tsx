// L'espace public des affiliés : rejoindre le programme ou recevoir son lien ; une fois entré, liens, ventes, versements.
import { notFound } from 'next/navigation';
import { q, one } from '@/lib/db';
import { siteUrl } from '@/lib/config';
import { dateCourte } from '@/lib/format';
import { marque } from '@/lib/marque';
import { montant } from '@/lib/studio/argent';
import { affilieConnecte } from '@/lib/studio/affiliation/affilies';
import { direCommission, lireProgramme } from '@/lib/studio/affiliation/programme';
import { etatCommission } from '@/lib/studio/affiliation/commissions';
import Logo from '@/components/Logo';
import Pied from '@/components/Pied';
import Onglets from '@/components/Onglets';
import FormAdmin from '@/components/FormAdmin';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import CopierLien from '@/components/studio/CopierLien';
import { candidater, changerVersement, demanderLien, quitter } from './actions';
import './affiliation.css';

export const metadata = { title: 'Affiliate program' };

export default async function Affiliation({ searchParams }: { searchParams: Promise<{ onglet?: string; lien?: string }> }) {
  const [p, a, m, sp] = await Promise.all([lireProgramme(), affilieConnecte(), marque(), searchParams]);
  if (!a) {
    if (!p.actif) notFound();
    const onglet = sp.onglet === 'connexion' || sp.lien ? 'connexion' : 'rejoindre';
    return (
      <>
        <main className="aff">
          <div className="aff-tete"><Logo href="/" /></div>
          <div className="aff-porte">
            <h1>{onglet === 'rejoindre' ? `Recommend ${m.nom}, get paid` : 'Open your affiliate space'}</h1>
            <p>{onglet === 'rejoindre' ? `Share your link and earn ${direCommission(p.commission)}.` : 'Enter your email: we send you a link, no password needed.'}</p>
            <Onglets base="/affiliation" actif={onglet} onglets={[{ id: 'rejoindre', label: 'Join' }, { id: 'connexion', label: 'I am already an affiliate' }]} />
            {sp.lien ? <p className="message erreur" style={{ marginBottom: 16 }}>This link has already been used or has expired. Ask for a new one.</p> : null}
            <div className="carte pad">
              {onglet === 'connexion' ? (
                <FormAdmin action={demanderLien} bouton="Send my link" enCours="Sending…"><label className="champ"><span>Email</span><input className="input" name="email" type="email" autoComplete="email" required /></label></FormAdmin>
              ) : (
                <FormAdmin action={candidater} bouton={p.validation ? 'Apply' : 'Join'} enCours="Sending…">
                  <div className="grille-2">
                    <label className="champ"><span>First name</span><input className="input" name="first_name" autoComplete="given-name" maxLength={80} required /></label>
                    <label className="champ"><span>Last name</span><input className="input" name="last_name" autoComplete="family-name" maxLength={80} /></label>
                  </div>
                  <label className="champ"><span>Email</span><input className="input" name="email" type="email" autoComplete="email" required /></label>
                  <label className="champ"><span>PayPal address <em>(if different)</em></span><input className="input" name="payout_email" type="email" /></label>
                  <div className="piege" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
                  {p.conditions ? <><div className="aff-conditions">{p.conditions}</div><label className="case"><input type="checkbox" name="conditions" /><span>I accept these terms.</span></label></> : null}
                </FormAdmin>
              )}
            </div>
          </div>
        </main>
        <Pied />
      </>
    );
  }
  const onglet = ['sales', 'payouts', 'account'].includes(sp.onglet ?? '') ? sp.onglet! : 'links';
  return (
    <>
      <main className="aff">
        <div className="aff-tete"><Logo href="/affiliation" /><form action={quitter}><BoutonEnvoi className="btn discret sm">Log out</BoutonEnvoi></form></div>
        <h1 className="titre-page" style={{ marginBottom: 20 }}>{a.nom ? `Hello ${a.nom}` : 'Your affiliate space'}</h1>
        {a.status === 'pending' ? <div className="carte vide"><b>Your application is being reviewed</b>You receive an email as soon as it is accepted.</div> : (
          <>
            <Chiffres id={a.id} />
            <Onglets base="/affiliation" actif={onglet} onglets={[{ id: 'links', label: 'Links' }, { id: 'sales', label: 'Sales' }, { id: 'payouts', label: 'Payouts' }, { id: 'account', label: 'Account' }]} />
            {onglet === 'links' ? <Liens code={a.code} /> : onglet === 'sales' ? <Ventes id={a.id} /> : onglet === 'payouts' ? <Versements id={a.id} /> : (
              <div className="carte pad"><FormAdmin action={changerVersement}><label className="champ"><span>PayPal address for your payouts</span><input className="input" name="payout_email" type="email" defaultValue={a.payout_email ?? a.email ?? ''} required /></label></FormAdmin></div>
            )}
          </>
        )}
      </main>
      <Pied />
    </>
  );
}

const sommes = (l: { currency: string; cents: number | null }[]) => l.filter((x) => Number(x.cents)).map((x) => montant(Number(x.cents), x.currency)).join(' + ') || montant(0);

async function Chiffres({ id }: { id: string }) {
  const [n, g] = await Promise.all([
    one<{ clics: number; ventes: number }>(`select (select count(*)::int from affiliate_clicks where affiliate_id = $1) as clics, (select count(distinct sale_id)::int from commissions where affiliate_id = $1 and status <> 'canceled' and adjusts is null) as ventes`, [id]),
    q<{ currency: string; attente: number; paye: number }>(`select currency, coalesce(sum(amount_cents) filter (where status in ('pending','approved')), 0)::int as attente, coalesce(sum(amount_cents) filter (where status = 'paid'), 0)::int as paye from commissions where affiliate_id = $1 group by currency order by currency`, [id]),
  ]);
  return (
    <div className="tuiles">
      <div className="carte tuile"><small>Visits</small><b>{n!.clics}</b></div>
      <div className="carte tuile"><small>Sales</small><b>{n!.ventes}</b></div>
      <div className="carte tuile"><small>To come</small><b>{sommes(g.map((x) => ({ currency: x.currency, cents: x.attente })))}</b></div>
      <div className="carte tuile"><small>Paid</small><b>{sommes(g.map((x) => ({ currency: x.currency, cents: x.paye })))}</b></div>
    </div>
  );
}

async function Liens({ code }: { code: string }) {
  const tunnels = await q<{ name: string; slug: string }>(`select f.name, f.slug from funnels f where f.archived_at is null and exists (select 1 from funnel_steps s where s.funnel_id = f.id and s.published) order by f.created_at desc limit 50`);
  const base = `${siteUrl()}/a/${code}`;
  return (
    <div className="carte aff-liens">
      {tunnels.length === 0 ? <div className="aff-lien"><div className="t"><b>Home page</b><small>{base}?to=/</small></div><CopierLien valeur={`${base}?to=/`} /></div> : tunnels.map((t) => {
        const url = `${base}?to=/f/${t.slug}`;
        return <div key={t.slug} className="aff-lien"><div className="t"><b>{t.name}</b><small>{url}</small></div><CopierLien valeur={url} /></div>;
      })}
    </div>
  );
}

async function Ventes({ id }: { id: string }) {
  const l = await q<{ id: string; amount_cents: number; currency: string; status: string; available_at: string; created_at: string; titres: string | null; adjusts: string | null }>(
    `select k.id, k.amount_cents, k.currency, k.status, k.available_at, k.created_at, k.adjusts, (select string_agg(i.title, ', ' order by array_position(array['main','bump','upsell','downsell'], i.role), i.created_at) from sale_items i where i.sale_id = k.sale_id and i.status in ('paid','refunded')) as titres
     from commissions k where k.affiliate_id = $1 order by k.created_at desc limit 300`, [id]);
  if (l.length === 0) return <div className="carte vide"><b>No sales yet</b>Share your link: each sale it brings shows here.</div>;
  return (
    <div className="carte tableau-boite"><table className="tableau">
      <thead><tr><th>Date</th><th>Sale</th><th>Status</th><th className="nombre">Commission</th></tr></thead>
      <tbody>{l.map((c) => { const [t, k] = etatCommission(c); return <tr key={c.id}><td className="small">{dateCourte(c.created_at)}</td><td>{c.adjusts ? `Refund: ${c.titres}` : c.titres}</td><td><span className={`badge ${k}`}>{t}</span></td><td className="nombre">{montant(Number(c.amount_cents), c.currency)}</td></tr>; })}</tbody>
    </table></div>
  );
}

async function Versements({ id }: { id: string }) {
  const l = await q<{ id: string; amount_cents: number; currency: string; paid_at: string }>(`select id, amount_cents, currency, paid_at from affiliate_payouts where affiliate_id = $1 order by paid_at desc`, [id]);
  if (l.length === 0) return <div className="carte vide"><b>No payouts yet</b>Each payment sent to you shows here.</div>;
  return <div className="carte tableau-boite"><table className="tableau"><thead><tr><th>Date</th><th className="nombre">Amount</th></tr></thead><tbody>{l.map((v) => <tr key={v.id}><td>{dateCourte(v.paid_at)}</td><td className="nombre">{montant(Number(v.amount_cents), v.currency)}</td></tr>)}</tbody></table></div>;
}
