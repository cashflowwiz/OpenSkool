// Une conversation privée avec un membre. Elle n'existe en base qu'au premier message.
import { notFound } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { correspondant, peutEchanger } from '@/lib/messages';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Messagerie from '@/components/Messagerie';

export const metadata = { title: 'Messages' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Conversation({ params }: { params: Promise<{ membre: string }> }) {
  const { membre } = await params;
  const u = await exigerUtilisateur(`/messages/${membre}`);
  if (!UUID.test(membre) || membre === u.id || !(await peutEchanger(u.id))) notFound();
  const avec = await correspondant(membre);
  // Un ancien membre reste lisible dans une conversation déjà commencée ; l'envoi, lui, lui est refusé.
  if (!avec) notFound();
  return (
    <>
      <Nav u={u} actif="messages" />
      <main className="page">
        <Messagerie u={u} avec={avec} />
      </main>
      <Pied />
    </>
  );
}
