// La page de carte du mode d'essai pour une offre acceptée après le bon de commande (le pendant de la page de Stripe).
import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import { montant } from '@/lib/studio/argent';
import { payerLigne } from '@/app/paiement/actions';
import { caisseCourante } from '@/lib/studio/ventes/jeton';
import { estUuid } from '@/lib/studio/ventes/lecture';
import { allerApres } from '@/lib/studio/ventes/parcours';
import CadrePaiement from '@/components/studio/ventes/CadrePaiement';
import PayerEssai from '@/components/studio/ventes/PayerEssai';

export const metadata = { title: 'Your card' };
export const dynamic = 'force-dynamic';

export default async function Carte({ searchParams }: { searchParams: Promise<{ ligne?: string }> }) {
  const { ligne } = await searchParams;
  const c = await caisseCourante();
  const l = c && c.provider === 'test' && estUuid(ligne)
    ? await one<{ title: string; du: number; status: string; step_id: string | null; chemin: string | null }>(
      `select i.title, i.amount_cents - i.discount_cents as du, i.status, i.step_id, '/f/' || f.slug || '/' || s.slug as chemin
       from sale_items i left join funnel_steps s on s.id = i.step_id left join funnels f on f.id = s.funnel_id where i.id = $1 and i.sale_id = $2`, [ligne, c.sale_id]) : null;
  if (!c || !l || (l.status !== 'pending' && l.status !== 'paid')) return <CadrePaiement titre="This payment page has expired" sous="You haven’t been charged. Go back to the order form to start again." />;
  if (l.status === 'paid') redirect(await allerApres(c.sale_id, l.step_id, 'yes'));
  return (
    <CadrePaiement titre={l.title} sous={l.du > 0 ? montant(l.du, c.currency) : 'Nothing to pay today'}>
      <div className="ve-cadre"><PayerEssai action={payerLigne.bind(null, ligne)} bouton={l.du > 0 ? `Pay ${montant(l.du, c.currency)}` : 'Save my card'} /></div>
      {l.chemin ? <a className="ve-lien" href={l.chemin}>Go back</a> : null}
    </CadrePaiement>
  );
}
