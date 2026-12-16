// Les messages privés : la liste des conversations.
import { exigerUtilisateur } from '@/lib/auth';
import { peutEchanger } from '@/lib/messages';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import Messagerie from '@/components/Messagerie';

export const metadata = { title: 'Messages' };

export default async function Messages() {
  const u = await exigerUtilisateur('/messages');
  const acces = await peutEchanger(u.id);
  return (
    <>
      <Nav u={u} actif="messages" />
      <main className="page">
        {acces ? <Messagerie u={u} avec={null} /> : <div className="carte vide"><b>Members only</b>Messages unlock with access to a course.</div>}
      </main>
      <Pied />
    </>
  );
}
