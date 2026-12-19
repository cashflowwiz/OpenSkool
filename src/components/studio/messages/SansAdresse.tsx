// Les e-mails de marketing ne partent pas sans adresse postale : le dire avant l'envoi, avec le chemin pour la régler.
import Link from 'next/link';
import { adressePostalePosee } from '@/lib/studio/messages/envoi';

export default async function SansAdresse() {
  if (await adressePostalePosee()) return null;
  return (
    <div className="message info pas-pret" role="status">
      <span>Add your postal address to send marketing emails. The law requires it at the bottom of each one.</span>
      <Link className="btn sm" href="/studio/reglages">Add my address</Link>
    </div>
  );
}
