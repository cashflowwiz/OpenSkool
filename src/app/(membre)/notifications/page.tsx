// Pas de page dédiée : les notifications s'ouvrent sous la cloche. L'ancienne adresse mène à l'accueil.
import { redirect } from 'next/navigation';

export default function Notifications() {
  redirect('/accueil');
}
