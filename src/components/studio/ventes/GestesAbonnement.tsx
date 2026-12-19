// Arrêter un abonnement (à la fin de la période, ou tout de suite) et relancer son ouverture chez Stripe.
import Ajout from '@/components/Ajout';
import FormAdmin from '@/components/FormAdmin';
import { reessayerAbonnement, resilier } from '@/app/studio/ventes/actions';
import { dateCourte } from '@/lib/format';
import type { AbonnementListe } from '@/lib/studio/ventes/liste';

export const ETAT_ABO: Record<string, [string, string]> = {
  trialing: ['Free trial', 'violet'], active: ['Active', 'vert'], past_due: ['Payment failed', 'rouge'], canceling: ['Ending', 'orange'], canceled: ['Ended', ''], completed: ['Paid in full', 'vert'],
};

export default function GestesAbonnement({ a }: { a: AbonnementListe }) {
  if (a.status === 'canceled' || a.status === 'completed') return null;
  const periode = a.status === 'active' || a.status === 'trialing';
  return (
    <>
      {a.sync_error ? <FormAdmin action={reessayerAbonnement} bouton="Set up again" enCours="Setting up…"><input type="hidden" name="vente" value={a.sale_id} /></FormAdmin> : null}
      <Ajout geste carte={false} label="End" titre="End this subscription">
        <FormAdmin action={resilier} bouton="End subscription" enCours="Ending…">
          <input type="hidden" name="abonnement" value={a.id} />
          {periode ? <label className="case"><input type="radio" name="quand" value="periode" defaultChecked /><span>On {dateCourte(a.current_period_end)}, when the paid period ends</span></label> : null}
          <label className="case"><input type="radio" name="quand" value="maintenant" defaultChecked={!periode} /><span>Now. Access closes right away.</span></label>
        </FormAdmin>
      </Ajout>
    </>
  );
}
