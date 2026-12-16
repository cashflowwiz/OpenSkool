// Le lien en bas des annonces : un bouton confirme (un robot qui ouvre le lien ne désinscrit personne).
import { q } from '@/lib/db';
import Logo from '@/components/Logo';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import { redirect } from 'next/navigation';
import Pied from '@/components/Pied';

export const metadata = { title: 'Unsubscribe', referrer: 'no-referrer' };

async function desinscrire(f: FormData) {
  'use server';
  const t = String(f.get('t') ?? '');
  if (/^[A-Za-z0-9_-]{20,40}$/.test(t)) await q(`update users set email_notifications = false where unsubscribe_token = $1`, [t]);
  redirect('/desinscription?fait=1');
}

export default async function Desinscription({ searchParams }: { searchParams: Promise<{ t?: string; fait?: string }> }) {
  const sp = await searchParams;
  return (
    <>
    <main className="connexion">
      <div className="carte boite">
        <Logo />
        {sp.fait ? (
          <>
            <h1>Done</h1>
            <p className="muted">You won&apos;t get announcements by email anymore. They stay visible in your notifications, and you can turn emails back on from your account.</p>
          </>
        ) : (
          <>
            <h1>Stop announcement emails</h1>
            <p className="muted" style={{ marginBottom: 22 }}>Login emails will keep arriving as usual.</p>
            <form action={desinscrire}>
              <input type="hidden" name="t" value={sp.t ?? ''} />
              <BoutonEnvoi className="btn primaire lg plein">Unsubscribe</BoutonEnvoi>
            </form>
          </>
        )}
      </div>
    </main>
    <Pied />
    </>
  );
}
