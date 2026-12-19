// La confirmation d'une adresse (double confirmation). Un robot qui ouvre le lien ne confirme personne : il faut le bouton.
import { redirect } from 'next/navigation';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { contactParJeton } from '@/lib/studio/contacts';
import { confirmer } from '@/lib/studio/messages/confirmation';
import PagePublique, { META } from '../../PagePublique';
import { preuve } from '../../preuve';

export const metadata = { title: 'Confirm your email', ...META };

async function valider(f: FormData) {
  'use server';
  const jeton = String(f.get('jeton') ?? '');
  const c = await contactParJeton(jeton);
  if (!c) redirect('/');
  await confirmer(c.id, await preuve('Confirmation page', 'Confirm my email', '/e/confirmer'));
  redirect(`/e/confirmer/${jeton}`);
}

export default async function Confirmer({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  const c = await contactParJeton(jeton);
  if (!c || !c.email) return <PagePublique titre="This link is not valid" texte="Open it again from the email you received." />;
  if (c.email_status === 'active') return <PagePublique titre="Your email is confirmed" texte={<>You will hear from us at <b>{c.email}</b>.</>} />;
  if (c.email_status === 'bounced' || c.email_status === 'complained') return <PagePublique titre="This address can't be confirmed" texte="Sign up again with another email address." />;
  return (
    <PagePublique titre="Confirm your email" texte={<>You signed up with <b>{c.email}</b>.</>}>
      <form action={valider}>
        <input type="hidden" name="jeton" value={jeton} />
        <BoutonEnvoi className="btn primaire lg plein">Confirm my email</BoutonEnvoi>
      </form>
    </PagePublique>
  );
}
