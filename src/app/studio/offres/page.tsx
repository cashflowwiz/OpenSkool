import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { montant } from '@/lib/studio/argent';
import { phrasePrix } from '@/lib/studio/ventes/calcul';
import { listeCoupons, listeOffres, type Coupon, type OffreListee } from '@/lib/studio/ventes/catalogue';
import { DEVISES, lireReglagesVentes } from '@/lib/studio/ventes/reglages';
import Ajout from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import FormAdmin from '@/components/FormAdmin';
import Onglets from '@/components/Onglets';
import CopierLien from '@/components/studio/CopierLien';
import ChampsCoupon from '@/components/studio/ventes/ChampsCoupon';
import ChampsPrix from '@/components/studio/ventes/ChampsPrix';
import { archiverCoupon, changerCoupon, nouveauCoupon, nouvelleOffre } from './actions';
import '@/components/studio/ventes/admin.css';

export const metadata = { title: 'Offers' };

export default async function Offres({ searchParams }: { searchParams: Promise<{ onglet?: string; voir?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = sp.onglet === 'coupons' ? 'coupons' : 'offers', archives = sp.voir === 'archived';
  const [actives, archivees, coupons, r] = await Promise.all([listeOffres(false), listeOffres(true), listeCoupons(fuseau()), lireReglagesVentes()]);
  const vivants = coupons.filter((c) => !c.archived_at);
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">Offers</h1></div>
      <Onglets base="/studio/offres" actif={onglet} onglets={[{ id: 'offers', label: 'Offers', compte: actives.length }, { id: 'coupons', label: 'Coupons', compte: vivants.length }]} />
      {onglet === 'offers' ? (
        <>
          <div className="va-haut">
            <Ajout label="New offer"><FormAdmin action={nouvelleOffre} bouton="Create offer" enCours="Creating…">
              <label className="champ"><span>Name</span><input className="input" name="name" required maxLength={120} autoFocus placeholder="Writing course" /></label>
              <ChampsPrix devises={DEVISES} devise={r.devise} sansLabel />
            </FormAdmin></Ajout>
            <Voir base="/studio/offres?onglet=offers" archives={archives} n={archivees.length} />
          </div>
          <ListeOffres offres={archives ? archivees : actives} archives={archives} />
        </>
      ) : (
        <>
          <div className="va-haut">
            <Ajout label="New coupon"><FormAdmin action={nouveauCoupon} bouton="Create coupon" enCours="Creating…"><ChampsCoupon devises={DEVISES} devise={r.devise} offres={actives} /></FormAdmin></Ajout>
            <Voir base="/studio/offres?onglet=coupons" archives={archives} n={coupons.length - vivants.length} />
          </div>
          <ListeCoupons coupons={archives ? coupons.filter((c) => c.archived_at) : vivants} offres={[...actives, ...archivees]} devise={r.devise} archives={archives} />
        </>
      )}
    </>
  );
}

// La bascule vers les éléments archivés, seulement quand il y en a.
function Voir({ base, archives, n }: { base: string; archives: boolean; n: number }) {
  if (n === 0 && !archives) return null;
  return <div className="segments"><Link href={base} aria-current={archives ? undefined : 'page'}>Active</Link><Link href={`${base}&voir=archived`} aria-current={archives ? 'page' : undefined}>Archived {n}</Link></div>;
}

function ListeOffres({ offres, archives }: { offres: OffreListee[]; archives: boolean }) {
  if (offres.length === 0) return <div className="carte vide">{archives ? <b>No archived offers</b> : <><b>No offers yet</b>Create one, then put it on a checkout page.</>}</div>;
  return (
    <div className="carte">{offres.map((o) => (
      <div key={o.id} className="va-ligne">
        {o.image_url ? <img className="va-vignette" src={o.image_url} alt="" /> : <span className="va-vignette" aria-hidden="true">{o.name.slice(0, 1).toUpperCase()}</span>}
        <div className="t"><Link href={`/studio/offres/${o.id}`}><b>{o.name}</b></Link><small>{o.prix.length ? o.prix.slice(0, 3).map(phrasePrix_).join(' · ') + (o.prix.length > 3 ? ` · ${o.prix.length - 3} more` : '') : 'No price yet'}</small></div>
        <span className="small muted tnum">{o.sales_limit === 0 ? 'Sold out' : `${o.vendues}${o.sales_limit ? ` of ${o.sales_limit}` : ''} sold`}</span>
        <span className="m">{o.encaisse.length ? o.encaisse.map((g) => montant(g.cents, g.currency)).join(' + ') : montant(0, o.prix[0]?.currency ?? 'USD')}</span>
      </div>
    ))}</div>
  );
}
const phrasePrix_ = (p: OffreListee['prix'][number]) => phrasePrix({ ...p, offre: '' });

function ListeCoupons({ coupons, offres, devise, archives }: { coupons: Coupon[]; offres: OffreListee[]; devise: string; archives: boolean }) {
  if (coupons.length === 0) return <div className="carte vide">{archives ? <b>No archived coupons</b> : <><b>No coupons yet</b>Create a code your buyers can type at checkout.</>}</div>;
  return (
    <div className="carte">{coupons.map((c) => {
      const detail = [
        c.offer_ids.length === 0 ? 'All offers' : offres.filter((o) => c.offer_ids.includes(o.id)).map((o) => o.name).join(', '),
        c.recurring ? 'every payment' : 'first payment', c.jour ? (c.expire ? `ended ${c.jour}` : `until ${c.jour}`) : '',
      ].filter(Boolean).join(' · ');
      const fini = c.max_uses !== null && c.used >= c.max_uses;
      return (
        <div key={c.id} className="va-ligne">
          <div className="t"><b>{c.code}</b>{c.expire ? <> <span className="badge orange">Expired</span></> : fini ? <> <span className="badge orange">Used up</span></> : null}<small>{detail}</small></div>
          <span className="m">-{c.kind === 'percent' ? `${c.value}%` : montant(c.value, c.currency ?? devise)}</span>
          <span className="small muted tnum">{c.used}{c.max_uses ? ` of ${c.max_uses}` : ''} used</span>
          <CopierLien valeur={c.code} label="Copy" />
          {archives ? <form action={archiverCoupon}><input type="hidden" name="coupon" value={c.id} /><input type="hidden" name="vers" value="actif" /><BoutonEnvoi className="btn sm">Restore</BoutonEnvoi></form> : (
            <>
              <Ajout geste carte={false} label="Edit" titre={c.code}><FormAdmin action={changerCoupon}><ChampsCoupon devises={DEVISES} devise={devise} offres={offres.filter((o) => !o.archived_at || c.offer_ids.includes(o.id))} coupon={c} /></FormAdmin></Ajout>
              <form action={archiverCoupon}><input type="hidden" name="coupon" value={c.id} /><BoutonEnvoi className="btn discret sm">Archive</BoutonEnvoi></form>
            </>
          )}
        </div>
      );
    })}</div>
  );
}
