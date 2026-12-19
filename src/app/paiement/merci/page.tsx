// La fin du parcours quand le tunnel n'a pas sa propre page de remerciement : la commande complète, et l'accès.
import { caisseCourante } from '@/lib/studio/ventes/jeton';
import CadrePaiement from '@/components/studio/ventes/CadrePaiement';
import RecuCommande from '@/components/studio/ventes/RecuCommande';

export const metadata = { title: 'Your order' };
export const dynamic = 'force-dynamic';

export default async function Merci() {
  const c = await caisseCourante();
  if (!c || c.status !== 'paid') return <CadrePaiement titre="Thank you" sous="Your receipt is in your inbox, with everything you bought." />;
  return <CadrePaiement titre="Thank you for your order" sous={<>We’re sending your receipt to {c.email}.</>}><RecuCommande caisse={c} /></CadrePaiement>;
}
