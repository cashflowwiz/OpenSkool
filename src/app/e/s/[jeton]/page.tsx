// L'arrêt des SMS par un lien, pour les messages dont l'expéditeur ne reçoit pas les réponses.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { ipDe, limiter } from '@/lib/securite';
import { contactParCode } from '@/lib/studio/sms/envoi';
import { changerPourNumero } from '@/lib/studio/sms/reception';
import PagePublique, { META } from '../../PagePublique';
import { preuve } from '../../preuve';

export const metadata = { title: 'Text messages', ...META };

// Le code est court : on ne laisse personne en essayer des milliers.
async function lire(code: string) {
  return (await limiter(`arret-sms:${ipDe(await headers())}`, 60, 600)) ? contactParCode(code) : null;
}

async function changer(f: FormData) {
  'use server';
  const code = String(f.get('code') ?? ''), c = await lire(code);
  if (!c) redirect('/');
  const arret = f.get('geste') !== 'reprendre';
  await changerPourNumero(c, arret ? 'opted_out' : 'opted_in', await preuve('SMS link', arret ? 'Stop text messages' : 'Get texts again', '/e/s'));
  redirect(`/e/s/${code}`);
}

export default async function ArretSms({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  const c = await lire(jeton);
  if (!c || !c.phone) return <PagePublique titre="This link is not valid" texte="Open it again from the text you received." />;
  const arrete = c.sms_status === 'opted_out';
  // Le numéro n'est montré qu'en partie : le lien peut avoir été transféré.
  const numero = `•••• ${c.phone.slice(-4)}`;
  return (
    <PagePublique titre={arrete ? 'No more texts' : 'Stop our texts?'} texte={arrete ? <>We won&apos;t text <b>{numero}</b> anymore.</> : <>We text <b>{numero}</b>.</>}>
      <form action={changer}>
        <input type="hidden" name="code" value={jeton} />
        <BoutonEnvoi className={arrete ? 'btn lg plein' : 'btn primaire lg plein'} name="geste" value={arrete ? 'reprendre' : 'stop'}>{arrete ? 'Get texts again' : 'Stop text messages'}</BoutonEnvoi>
      </form>
    </PagePublique>
  );
}
