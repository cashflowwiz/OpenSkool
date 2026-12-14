'use server';
import { redirect } from 'next/navigation';
import { exigerUtilisateur } from '@/lib/auth';
import { invitationDuJeton, accepterInvitation } from '@/lib/invitations';

// Un membre déjà connecté rejoint par le lien : l'accès s'ouvre, puis l'accueil.
export async function rejoindre(f: FormData): Promise<void> {
  const j = String(f.get('jeton') ?? '');
  const u = await exigerUtilisateur(`/invitation/${j}`);
  const inv = await invitationDuJeton(j);
  if (!inv) redirect('/accueil');
  const r = await accepterInvitation(inv, u);
  redirect(r === 'ok' || r === 'deja' ? '/accueil' : `/invitation/${j}`);
}
