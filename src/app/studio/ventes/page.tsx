import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { q } from '@/lib/db';
import { dateCourte } from '@/lib/format';
import { montant } from '@/lib/studio/argent';
import { chaque } from '@/lib/studio/ventes/calcul';
import { chercherAbonnements, chercherVentes, ETATS, ETATS_ABO, PAR_PAGE, resumeVentes } from '@/lib/studio/ventes/liste';
import { cleStripe, cleWhop, DEVISES, enProduction, lireReglagesVentes, UN_CLIC } from '@/lib/studio/ventes/reglages';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import ReglagesPaiements from '@/components/ReglagesPaiements';
import Personne from '@/components/studio/Personne';
import GestesAbonnement, { ETAT_ABO } from '@/components/studio/ventes/GestesAbonnement';
import { enregistrerReglages } from './actions';
import { ETAT_VENTE, suiteAbo } from './etats';
import '@/components/studio/ventes/admin.css';

export const metadata = { title: 'Sales' };
type Recherche = { onglet?: string; partie?: string; q?: string; etat?: string; offre?: string; du?: string; au?: string; page?: string };

export default async function Ventes({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = ['subscriptions', 'payments'].includes(sp.onglet ?? '') ? sp.onglet! : 'orders';
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Sales</h1></div>
      <Onglets base="/studio/ventes" actif={onglet} onglets={[{ id: 'orders', label: 'Orders' }, { id: 'subscriptions', label: 'Subscriptions' }, { id: 'payments', label: 'Payments' }]} />
      {onglet === 'orders' ? <Commandes sp={sp} /> : onglet === 'subscriptions' ? <Abonnements sp={sp} /> : <Paiements partie={PARTIES.find(([p]) => p === sp.partie)?.[0] ?? 'settings'} />}
    </>
  );
}

const adresse = (o: Record<string, string | undefined>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v) u.set(k, v); const s = u.toString(); return s ? `?${s}` : ''; };

async function Commandes({ sp }: { sp: Recherche }) {
  const filtre = { texte: sp.q, etat: sp.etat, offre: sp.offre, du: sp.du, au: sp.au }, tz = fuseau();
  const page = Math.max(1, Number(sp.page) || 1);
  const [ventes, resume, offres] = await Promise.all([chercherVentes(filtre, tz, page), resumeVentes(filtre, tz), q<{ id: string; name: string }>(`select id, name from offers order by name`)]);
  const filtree = Object.values(filtre).some(Boolean), garde = { q: sp.q, etat: sp.etat, offre: sp.offre, du: sp.du, au: sp.au };
  if (resume.n === 0 && !filtree) {
    const essais = (await resumeVentes({ etat: 'test' }, tz)).n;
    return <div className="carte vide"><b>No orders yet</b>Put an <Link className="lien" href="/studio/offres">offer</Link> on a checkout page, and each order shows here.{essais ? <> <Link className="lien" href="/studio/ventes?etat=test">See {essais} test {essais === 1 ? 'order' : 'orders'}</Link></> : null}</div>;
  }
  return (
    <>
      <form className="va-filtres" action="/studio/ventes">
        <input className="input" type="search" name="q" defaultValue={sp.q} placeholder="Name, email or order number" aria-label="Search" />
        <select className="select" name="etat" defaultValue={sp.etat ?? ''} aria-label="Status">{ETATS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        <select className="select" name="offre" defaultValue={sp.offre ?? ''} aria-label="Offer"><option value="">All offers</option>{offres.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <input className="input" type="date" name="du" defaultValue={sp.du} aria-label="From" /><input className="input" type="date" name="au" defaultValue={sp.au} aria-label="To" />
        <button className="btn">Filter</button>
        {filtree ? <Link className="btn discret" href="/studio/ventes">Clear</Link> : null}
      </form>
      <div className="va-haut">
        <span className="va-somme"><b>{resume.n}</b> {resume.n === 1 ? 'order' : 'orders'}{resume.net.map((x) => <span key={x.currency}> · <b>{montant(x.cents, x.currency)}</b></span>)}</span>
        {resume.n ? <a className="btn sm" href={`/api/studio/ventes/export${adresse(garde)}`}>Export CSV</a> : null}
      </div>
      {ventes.length === 0 ? <div className="carte vide"><b>No order matches</b><Link className="lien" href="/studio/ventes">Show all orders</Link></div> : (
        <div className="carte tableau-boite"><table className="tableau">
          <thead><tr><th>Order</th><th>Customer</th><th className="tel-non">Items</th><th className="tel-non">Status</th><th className="nombre">Paid</th></tr></thead>
          <tbody>{ventes.map((v) => { const [t, k] = ETAT_VENTE[v.status] ?? [v.status, '']; return (
            <tr key={v.id}>
              <td><Link className="lien" href={`/studio/ventes/${v.id}`}>#{v.number}</Link><div className="small muted" style={{ whiteSpace: 'nowrap' }}>{dateCourte(v.at)}</div></td>
              <td><Personne id={v.contact_id} nom={v.nom} email={v.email} />{v.nom ? <div className="small muted tel-non">{v.email}</div> : null}</td>
              <td className="tel-non small">{v.offres}</td>
              <td className="tel-non"><span className={`badge ${k}`}>{t}</span>{v.test ? <> <span className="badge">Test</span></> : null}</td>
              <td className="nombre">{montant(v.encaisse - v.rembourse, v.currency)}{v.rembourse > 0 ? <div className="small muted">{montant(v.rembourse, v.currency)} refunded</div> : null}</td>
            </tr>); })}</tbody>
        </table></div>
      )}
      {resume.n > PAR_PAGE ? (
        <div className="ligne" style={{ justifyContent: 'center', marginTop: 16 }}>
          {page > 1 ? <Link className="btn sm" href={`/studio/ventes${adresse({ ...garde, page: String(page - 1) })}`}>Newer</Link> : null}
          <span className="small muted">Page {page} of {Math.ceil(resume.n / PAR_PAGE)}</span>
          {page * PAR_PAGE < resume.n ? <Link className="btn sm" href={`/studio/ventes${adresse({ ...garde, page: String(page + 1) })}`}>Older</Link> : null}
        </div>
      ) : null}
    </>
  );
}

async function Abonnements({ sp }: { sp: Recherche }) {
  const l = await chercherAbonnements({ etat: sp.etat, texte: sp.q });
  const filtree = Boolean(sp.etat || sp.q);
  if (l.length === 0 && !filtree) return <div className="carte vide"><b>No subscriptions yet</b>Give an <Link className="lien" href="/studio/offres">offer</Link> a subscription or installment price, and each customer shows here.</div>;
  return (
    <>
      <form className="va-filtres" action="/studio/ventes">
        <input type="hidden" name="onglet" value="subscriptions" />{sp.etat ? <input type="hidden" name="etat" value={sp.etat} /> : null}
        <input className="input" type="search" name="q" defaultValue={sp.q} placeholder="Name, email or offer" aria-label="Search" /><button className="btn">Search</button>
        <div className="segments fin">{ETATS_ABO.map(([v, t]) => <Link key={v} href={`/studio/ventes${adresse({ onglet: 'subscriptions', etat: v, q: sp.q })}`} aria-current={(sp.etat ?? '') === v ? 'page' : undefined}>{t}</Link>)}</div>
      </form>
      {l.length === 0 ? <div className="carte vide"><b>No subscription matches</b><Link className="lien" href="/studio/ventes?onglet=subscriptions">Show all</Link></div> : (
        <div className="carte">{l.map((a) => { const [t, k] = ETAT_ABO[a.status]; return (
          <div key={a.id} className="va-ligne">
            <div className="t"><b><Link href={`/studio/ventes/${a.sale_id}`}>{a.titre}</Link></b>
              <small><Personne id={a.contact_id} nom={a.nom} email={a.email} /> · {suiteAbo(a)}</small>{a.sync_error ? <small>Not set up in Stripe: {a.sync_error}</small> : null}</div>
            <span className={`badge ${k}`}>{t}</span>{a.test && enProduction() ? <span className="badge">Test</span> : null}
            <span className="m">{montant(a.amount_cents, a.currency)} <span className="small muted">{chaque(a.interval, a.interval_count)}</span></span>
            <GestesAbonnement a={a} />
          </div>); })}</div>
      )}
    </>
  );
}

const PARTIES = [['settings', 'Settings'], ['stripe', 'Stripe'], ['whop', 'Whop']] as const;
type Partie = (typeof PARTIES)[number][0];

async function Paiements({ partie }: { partie: Partie }) {
  const [r, stripe, whop] = await Promise.all([lireReglagesVentes(), cleStripe(), cleWhop()]);
  const adresse = (p: Partie) => `/studio/ventes?onglet=payments${p === 'settings' ? '' : `&partie=${p}`}`;
  const ajouter = (p: Partie) => <>. <Link className="lien" href={adresse(p)}>Add your keys</Link></>;
  return (
    <>
      <div className="va-sous"><div className="segments">{PARTIES.map(([p, nom]) => <Link key={p} href={adresse(p)} aria-current={partie === p ? 'page' : undefined}>{nom}</Link>)}</div></div>
      {partie !== 'settings' ? (
        <div className="va-etroit"><ReglagesPaiements key={partie} seul={partie} ventes /></div>
      ) : (
        <div className="carte pad va-etroit">
          <FormAdmin action={enregistrerReglages}>
            <fieldset className="va-bloc"><legend>Take payments with</legend>
              <label className="case"><input type="radio" name="fournisseur" value="stripe" defaultChecked={r.fournisseur === 'stripe'} /><span>Stripe{stripe === 'test' ? ', with your test key. Only you can place an order.' : stripe ? '' : ajouter('stripe')}</span></label>
              <label className="case"><input type="radio" name="fournisseur" value="whop" defaultChecked={r.fournisseur === 'whop'} /><span>Whop{whop === 'test' ? ', with your sandbox key. Only you can place an order.' : whop ? '' : ajouter('whop')}</span></label>
              <label className="case"><input type="radio" name="fournisseur" value="test" defaultChecked={r.fournisseur === 'test'} /><span>Test cards. Nothing is charged, and only you can place an order.</span></label>
            </fieldset>
            <div className="grille-2">
              <label className="champ"><span>Currency of new prices</span><select className="select" name="devise" defaultValue={r.devise}>{DEVISES.map((d) => <option key={d}>{d}</option>)}</select></label>
              <label className="champ"><span>One-click offers stay open for</span><select className="select" name="un_clic" defaultValue={r.un_clic_minutes}>{UN_CLIC.map(([m, t]) => <option key={m} value={m}>{t}</option>)}</select></label>
            </div>
          </FormAdmin>
        </div>
      )}
    </>
  );
}
