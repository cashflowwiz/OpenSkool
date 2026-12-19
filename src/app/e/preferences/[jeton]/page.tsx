// Les préférences d'un contact, ouvertes depuis le pied d'un e-mail. Ouvrir la page ne change rien : il faut le bouton.
import { redirect } from 'next/navigation';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { changerStatutEmail, changerStatutSms, contactParJeton } from '@/lib/studio/contacts';
import { desinscrire } from '@/lib/studio/messages/suivi';
import PagePublique, { META } from '../../PagePublique';
import { preuve } from '../../preuve';

export const metadata = { title: 'Email preferences', ...META };

async function changer(f: FormData) {
  'use server';
  const jeton = String(f.get('jeton') ?? ''), geste = f.get('geste');
  const c = await contactParJeton(jeton);
  if (!c) redirect('/');
  if (geste === 'stop') await desinscrire(c.id, f.get('m'), await preuve('Preferences page', 'Unsubscribe', '/e/preferences'));
  // Une adresse en erreur ou signalée en spam ne se réinscrit pas d'elle-même.
  if (geste === 'reprendre' && c.email_status === 'unsubscribed') await changerStatutEmail(c.id, 'active', await preuve('Preferences page', 'Subscribe again', '/e/preferences'));
  if (geste === 'stop-sms') await changerStatutSms(c.id, 'opted_out', await preuve('Preferences page', 'Stop text messages', '/e/preferences'));
  redirect(`/e/preferences/${jeton}`);
}

export default async function Preferences({ params, searchParams }: { params: Promise<{ jeton: string }>; searchParams: Promise<{ m?: string }> }) {
  const [{ jeton }, { m }] = await Promise.all([params, searchParams]);
  const c = await contactParJeton(jeton);
  if (!c) return <PagePublique titre="This link is not valid" texte="Open it again from the email you received." />;
  const inscrit = c.email_status === 'active' || c.email_status === 'unconfirmed';
  return (
    <PagePublique titre={inscrit ? 'Stop our emails?' : 'You are unsubscribed'}
      texte={inscrit ? <>We write to <b>{c.email}</b>.</> : <>We won&apos;t send news or offers to <b>{c.email}</b> anymore.</>}>
      <form action={changer} className="form">
        <input type="hidden" name="jeton" value={jeton} />
        <input type="hidden" name="m" value={typeof m === 'string' ? m : ''} />
        {inscrit ? <BoutonEnvoi className="btn primaire lg plein" name="geste" value="stop">Unsubscribe</BoutonEnvoi> : null}
        {c.email_status === 'unsubscribed' ? <BoutonEnvoi className="btn lg plein" name="geste" value="reprendre">Subscribe again</BoutonEnvoi> : null}
        {c.sms_status === 'opted_in' ? <BoutonEnvoi className="btn lg plein" name="geste" value="stop-sms">Stop text messages</BoutonEnvoi> : null}
      </form>
    </PagePublique>
  );
}
