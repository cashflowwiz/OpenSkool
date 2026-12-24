import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { dateCourte, dateHeure } from '@/lib/format';
import { montant } from '@/lib/studio/argent';
import { chaque, phraseSuite } from '@/lib/studio/ventes/calcul';
import { chercherAbonnements, debitsDeFiche, lignesDeFiche, lireFiche, nomsDesDons, type DebitFiche, type Fiche, type LigneFiche } from '@/lib/studio/ventes/liste';
import { PAYS } from '@/lib/studio/tunnels/pays';
import Ajout from '@/components/Ajout';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import Personne from '@/components/studio/Personne';
import GestesAbonnement, { ETAT_ABO } from '@/components/studio/ventes/GestesAbonnement';
import { rembourserDebit } from '../actions';
import { ETAT_VENTE, suiteAbo } from '../etats';
import '@/components/studio/ventes/admin.css';
import Retour from '@/components/Retour';

export const metadata = { title: 'Order' };
const ROLE: Record<string, string> = { main: 'Main offer', bump: 'Order bump', upsell: 'Upsell', downsell: 'Downsell' };
const DEBIT: Record<string, string> = { initial: 'Order', upsell: 'One-click offer', renewal: 'Renewal', installment: 'Installment' };

export default async function Commande({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  await exigerAdmin();
  const v = await lireFiche((await params).id);
  if (!v) notFound();
  const [lignes, debits, abos] = await Promise.all([lignesDeFiche(v.id), debitsDeFiche(v.id), chercherAbonnements({ vente: v.id })]);
  const onglets = [{ id: 'items', label: 'Items', compte: lignes.length }, { id: 'payments', label: 'Payments', compte: debits.length }, ...(abos.length ? [{ id: 'subscriptions', label: 'Subscriptions', compte: abos.length }] : []), { id: 'access', label: 'Access' }];
  const demande = (await searchParams).onglet, onglet = onglets.some((o) => o.id === demande) ? demande! : 'items';
  const [etat, ton] = ETAT_VENTE[v.status] ?? [v.status, ''];
  const regles = debits.filter((d) => d.status !== 'failed' && d.status !== 'pending');
  const net = regles.reduce((s, d) => s + d.amount_cents - d.refunded_cents, 0);
  return (
    <>
      <Retour href="/studio/ventes">Orders</Retour>
      <div className="entete-page">
        <div>
          <h1 className="titre-page">Order #{v.number} <span className={`badge ${ton}`}>{etat}</span>{v.test ? <> <span className="badge">Test</span></> : null}</h1>
          <div className="va-infos">
            <Personne id={v.contact_id} nom={v.nom} email={v.email} />{v.nom ? <span>{v.email}</span> : null}<span>{dateHeure(v.paid_at)}</span>
            {v.tunnel ? <Link href={`/studio/tunnels/${v.tunnel_id}`}>{v.tunnel}</Link> : null}{v.coupon ? <span>Code {v.coupon}</span> : null}{v.affilie ? <span>From affiliate {v.affilie}</span> : null}
          </div>
        </div>
        <b className="titre-page tnum">{montant(net, v.currency)}</b>
      </div>
      <Onglets base={`/studio/ventes/${v.id}`} actif={onglet} onglets={onglets} />
      {onglet === 'items' ? <Articles v={v} lignes={lignes} /> : onglet === 'payments' ? <Paiements v={v} debits={debits} courent={abos.filter((a) => ['trialing', 'active', 'past_due'].includes(a.status)).map((a) => a.sale_item_id)} /> : onglet === 'subscriptions' ? (
        <div className="carte">{abos.map((a) => { const [t, k] = ETAT_ABO[a.status]; return (
          <div key={a.id} className="va-ligne"><div className="t"><b>{a.titre}</b><small>{suiteAbo(a)}</small>{a.sync_error ? <small>Not set up in Stripe: {a.sync_error}</small> : null}</div>
            <span className={`badge ${k}`}>{t}</span><span className="m">{montant(a.amount_cents, a.currency)} <span className="small muted">{chaque(a.interval, a.interval_count)}</span></span><GestesAbonnement a={a} /></div>); })}</div>
      ) : <Acces lignes={lignes} noms={await nomsDesDons(lignes)} />}
    </>
  );
}

function Articles({ v, lignes }: { v: Fiche; lignes: LigneFiche[] }) {
  const s = v.shipping;
  return (
    <>
      <div className="carte">{lignes.map((l) => (
        <div key={l.id} className="va-ligne">
          <div className="t"><b>{l.offer_id ? <Link href={`/studio/offres/${l.offer_id}`}>{l.title}</Link> : l.title}</b><small>{ROLE[l.role]}{l.plan ? ` · then ${phraseSuite(l.plan, v.currency, fuseau())}` : ''}</small></div>
          {l.status === 'refunded' ? <span className="badge rouge">Refunded</span> : null}
          <span className="m">{montant(l.amount_cents - l.discount_cents, v.currency)}{l.discount_cents > 0 ? <span className="small muted"> after {montant(l.discount_cents, v.currency)} off</span> : null}</span>
        </div>
      ))}</div>
      {s ? <div className="carte pad" style={{ marginTop: 14 }}><b className="small muted">Ship to</b><p style={{ whiteSpace: 'pre-line', marginTop: 6 }}>{[v.nom, s.line1, s.line2, [s.zip, s.city].filter(Boolean).join(' '), s.state, PAYS.find((p) => p.code === s.country)?.nom].filter(Boolean).join('\n')}</p></div> : null}
    </>
  );
}

function Paiements({ v, debits, courent }: { v: Fiche; debits: DebitFiche[]; courent: string[] }) {
  if (debits.length === 0) return <div className="carte vide"><b>Nothing was charged</b>This order was free, or its free trial is still running.</div>;
  return (
    <div className="carte">{debits.map((d) => {
      const reste = d.lignes.filter((l) => l.reste > 0);
      return (
        <div key={d.id} className="va-ligne">
          <div className="t"><b>{DEBIT[d.kind]}</b><small>{dateHeure(d.at)}{d.failure ? ` · ${d.failure}` : ''}{/^(pi|pay)_/.test(d.provider_ref ?? '') ? ` · ${d.provider_ref}` : ''}</small>
            {d.remboursements.map((r) => <small key={r.id}>{montant(r.amount_cents, v.currency)} {r.status === 'pending' ? 'refund in progress' : 'refunded'} on {dateCourte(r.at)}{r.reason ? `: ${r.reason}` : ''}</small>)}
            {d.dispute_status === 'open' ? <small>Access is closed until the bank decides.{d.lignes.some((l) => courent.includes(l.id)) ? <> The subscription still runs: <Link className="lien" href={`/studio/ventes/${v.id}?onglet=subscriptions`}>end it</Link> if you don’t want to charge this card again.</> : null}</small> : null}</div>
          {d.status === 'failed' ? <span className="badge rouge">Failed</span> : d.dispute_status ? <span className="badge orange">{{ open: 'Disputed', won: 'Dispute won', lost: 'Dispute lost' }[d.dispute_status]}</span> : d.status === 'refunded' ? <span className="badge rouge">Refunded</span> : null}
          <span className="m">{montant(d.amount_cents, v.currency)}</span>
          {d.status !== 'failed' && reste.length && d.dispute_status !== 'open' ? (
            <Ajout geste carte={false} label="Refund" titre="Refund this payment">
              <FormAdmin action={rembourserDebit} bouton="Refund" enCours="Refunding…">
                <input type="hidden" name="debit" value={d.id} />
                {reste.map((l) => <label key={l.id} className="va-remb"><span>{l.title} <span className="muted">up to {montant(l.reste, v.currency)}</span></span><input className="input" name={`ligne_${l.id}`} inputMode="decimal" placeholder="0" defaultValue={reste.length === 1 ? (l.reste / 100).toFixed(2) : ''} /></label>)}
                <label className="champ"><span>Reason <em>(optional)</em></span><input className="input" name="motif" maxLength={300} /></label>
                <p className="small muted">An item refunded in full closes its access and ends its subscription.</p>
              </FormAdmin>
            </Ajout>
          ) : null}
        </div>
      );
    })}</div>
  );
}

function Acces({ lignes, noms }: { lignes: LigneFiche[]; noms: Map<string, string> }) {
  const dons = (l: LigneFiche): string[] => [
    ...(l.grants.whole_space ? ['Every course'] : []), ...(l.grants.courses ?? []).map((c) => noms.get(c) ?? 'Deleted course'), ...(l.grants.files ?? []).map((f) => f.name),
    ...(l.grants.tags ?? []).map((t) => `Tag ${noms.get(t) ?? 'deleted'}`), ...(l.grants.sequences ?? []).map((s) => `Sequence ${noms.get(s) ?? 'deleted'}`),
  ];
  return (
    <div className="carte">{lignes.map((l) => { const d = dons(l); return (
      <div key={l.id} className="va-ligne"><div className="t"><b>{l.title}</b><small>{d.length ? d.join(' · ') : 'This offer gives no access.'}</small></div>
        {d.length ? <span className={`badge ${l.access_active ? 'vert' : 'rouge'}`}>{l.access_active ? 'Open' : `Closed ${dateCourte(l.revoked_at)}`}</span> : null}</div>); })}</div>
  );
}
