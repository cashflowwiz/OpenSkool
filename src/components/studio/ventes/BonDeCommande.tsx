// Le bon de commande d'une étape « checkout », posé par le bloc « checkout » des pages de tunnel. Lit en base les prix
// et les bumps de l'étape (step_prices). `apercu` : dans l'éditeur, rien ne s'envoie.
import Link from 'next/link';
import { utilisateurCourant } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { jeton } from '@/lib/securite';
import { contactCourant } from '@/lib/studio/tunnels/visiteur';
import { fournisseurActif } from '@/lib/studio/ventes/fournisseurs';
import { caisseCourante } from '@/lib/studio/ventes/jeton';
import { lireEtapeVente, offresDuTunnel } from '@/lib/studio/ventes/lecture';
import { MERCI } from '@/lib/studio/ventes/parcours';
import FormCommande from './FormCommande';
import './caisse.css';

const Message = ({ children }: { children: React.ReactNode }) => <div className="ve"><div className="ve-cadre ve-vide">{children}</div></div>;

export default async function BonDeCommande({ etapeId, bouton, apercu = false }: { etapeId: string; bouton?: string; apercu?: boolean }) {
  const etape = await lireEtapeVente(etapeId);
  const principaux = etape?.prix.filter((p) => p.role === 'main') ?? [];
  if (!etape || principaux.length === 0) {
    const admin = apercu || (await utilisateurCourant())?.vraiAdmin;
    return <Message>{admin ? <b>Add an offer to this order form in the step settings.</b> : <b>This page isn’t taking orders yet.</b>}</Message>;
  }
  const [actif, suites, contact, caisse] = await Promise.all([fournisseurActif(), offresDuTunnel(etape.funnel_id), apercu ? null : contactCourant(), apercu ? null : caisseCourante()]);
  if (!actif.ouvert && !apercu) return <Message><b>This page isn’t taking orders yet.</b></Message>;
  if (principaux.every((p) => p.epuise) && !apercu) return <Message><b>Sold out</b></Message>;
  const dejaPaye = caisse?.step_id === etape.id && caisse.status === 'paid' && (caisse.statut_vente === 'paid' || caisse.statut_vente === 'partially_refunded');
  return (
    <div className="ve" style={{ display: 'grid', gap: 14 }}>
      {dejaPaye ? <p className="ve-note">You already placed this order. <Link href={MERCI}>See your order</Link></p> : null}
      <FormCommande
        etapeId={etape.id} cle={jeton(32)} apercu={apercu} bouton={bouton} essai={actif.id === 'test'} maintenant={new Date().toISOString()} fuseau={fuseau()}
        offresSuivantes={suites.existe} livraisonSuivante={suites.physique}
        acheteur={{ prenom: contact?.first_name ?? '', nom: contact?.last_name ?? '', email: contact?.email ?? '' }}
        prix={etape.prix.map(({ offre_description: _d, sales_limit: _l, ...p }) => p)}
      />
    </div>
  );
}
