// L'abonnement d'un client, ouvert par le lien personnel de ses e-mails : son état, sa carte, la résiliation.
import { fuseau } from '@/lib/config';
import { montant } from '@/lib/studio/argent';
import { nouvelleCarteEssai, ouvrirCarte, payerMaintenant, resilierMoi } from '@/app/paiement/actions';
import { lireAbonnement } from '@/lib/studio/ventes/abonnements';
import { chaque, jourDe } from '@/lib/studio/ventes/calcul';
import { abonnementDuLien } from '@/lib/studio/ventes/recu';
import Confirmer from '@/components/Confirmer';
import CadrePaiement from '@/components/studio/ventes/CadrePaiement';
import PayerEssai, { BoutonAller } from '@/components/studio/ventes/PayerEssai';

export const metadata = { title: 'Your subscription' };
export const dynamic = 'force-dynamic';

export default async function MonAbonnement({ searchParams }: { searchParams: Promise<{ t?: string; changer?: string; carte?: string }> }) {
  const { t, changer, carte } = await searchParams;
  const id = await abonnementDuLien(t);
  const a = id ? await lireAbonnement(id) : null;
  if (!a || !t) return <CadrePaiement titre="This link has expired" sous="Use the link in your latest email." />;
  const jour = (d: Date | null) => (d ? jourDe(new Date(d).toISOString(), fuseau()) : '');
  const du = montant(Math.max(0, a.amount_cents - a.next_discount_cents), a.currency);
  const reste = a.installments_total === null ? null : a.installments_total - a.installments_paid;
  const etat = a.status === 'past_due' ? `Your last payment of ${du} didn’t go through.`
    : a.status === 'canceling' ? `Canceled. You keep your access until ${jour(a.cancel_at ?? a.current_period_end)}.`
      : a.status === 'canceled' ? `Ended on ${jour(a.canceled_at)}.`
        : a.status === 'completed' ? 'Everything is paid. Your access stays open.'
          : `Next payment: ${du} on ${jour(a.current_period_end)}${reste !== null ? `. ${reste} ${reste === 1 ? 'payment' : 'payments'} left` : `, ${chaque(a.interval, a.interval_count)}`}.`;
  const vivant = ['trialing', 'active', 'past_due', 'canceling'].includes(a.status);
  const essai = a.provider === 'test';
  const lien = `/paiement/abonnement?t=${encodeURIComponent(t)}`;
  return (
    <CadrePaiement titre={a.titre} sous={etat}>
      {carte === 'ok' && a.status !== 'past_due' ? <p className="ve-note" role="status">Your new card is saved.</p> : null}
      {vivant && a.amount_cents > 0 && a.status !== 'canceling' ? (
        essai && (changer || a.status === 'past_due') ? <div className="ve-cadre"><h3>Update your card</h3><PayerEssai action={nouvelleCarteEssai.bind(null, t)} bouton={a.status === 'past_due' ? `Pay ${du}` : 'Save my card'} />{changer ? <a className="ve-lien" href={lien}>Cancel</a> : null}</div>
          : (
            <div className="ve-gestes">
              {essai ? <a className="ve-btn" href={`${lien}&changer=1`}>Update my card</a> : <BoutonAller action={ouvrirCarte.bind(null, t)} label="Update my card" />}
              {a.status === 'past_due' ? <BoutonAller action={payerMaintenant.bind(null, t)} label={`Pay ${du} now`} doux /> : null}
            </div>
          )
      ) : null}
      {vivant && a.status !== 'canceling' && a.installments_total === null ? (
        <div><Confirmer action={resilierMoi} champs={{ t }} label="End my subscription" question={a.status === 'past_due' ? 'Your access ends now.' : `You keep your access until ${jour(a.current_period_end)}.`} oui="End subscription" enCours="Ending…" classe="ve-lien" /></div>
      ) : null}
    </CadrePaiement>
  );
}
