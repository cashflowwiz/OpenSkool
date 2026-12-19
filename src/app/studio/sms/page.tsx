import Link from 'next/link';
import { exigerAdmin } from '@/lib/auth';
import Onglets from '@/components/Onglets';
import BoiteSms from '@/components/studio/messages/BoiteSms';
import ListeBroadcasts from '@/components/studio/messages/ListeBroadcasts';
import ReglagesSms from '@/components/studio/messages/ReglagesSms';
import { nonLus } from '@/lib/studio/sms/fils';
import { manqueSms } from '@/lib/studio/sms/reglages';
import '../contacts/contacts.css';
import '@/components/studio/messages/messages.css';

export const metadata = { title: 'SMS' };
export const maxDuration = 300;

export default async function Sms({ searchParams }: { searchParams: Promise<{ onglet?: string; c?: string; r?: string }> }) {
  await exigerAdmin();
  const sp = await searchParams;
  const onglet = ['broadcasts', 'settings'].includes(sp.onglet ?? '') ? sp.onglet! : 'inbox';
  const [attente, manque] = await Promise.all([nonLus(), manqueSms()]);
  return (
    <>
      <div className="entete-page"><h1 className="titre-page">SMS</h1></div>
      <Onglets base="/studio/sms" actif={onglet} onglets={[{ id: 'inbox', label: 'Inbox', compte: attente }, { id: 'broadcasts', label: 'Broadcasts' }, { id: 'settings', label: 'Settings' }]} />
      {manque && onglet !== 'settings' ? <div className="message info pas-pret" role="status"><span>{manque}</span><Link className="btn sm" href={`/studio/sms?onglet=settings&r=${/sender/.test(manque) ? 'sender' : 'account'}`}>Open settings</Link></div> : null}
      {onglet === 'inbox' ? <BoiteSms ouvert={sp.c} /> : onglet === 'broadcasts' ? <ListeBroadcasts canal="sms" /> : <ReglagesSms volet={sp.r} />}
    </>
  );
}
