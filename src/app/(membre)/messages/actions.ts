'use server';
// Envoyer un message privé : session, accès des deux membres, prénom, pas de lien pour un membre, débit limité.
import { revalidatePath } from 'next/cache';
import { exigerUtilisateur } from '@/lib/auth';
import { contientLien, limiter } from '@/lib/securite';
import { ecrire, peutEchanger } from '@/lib/messages';

export interface EtatMessage { erreur?: string; n?: number }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function envoyerMessage(etat: EtatMessage, f: FormData): Promise<EtatMessage> {
  const u = await exigerUtilisateur();
  const a = String(f.get('a') ?? '');
  const corps = String(f.get('corps') ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!UUID.test(a) || a === u.id) return { erreur: 'This member doesn’t exist.' };
  if (!corps) return { erreur: 'Your message is empty.' };
  if (corps.length > 3000) return { erreur: 'Your message is over 3,000 characters.' };
  if (!(await peutEchanger(u.id))) return { erreur: 'Messages are for members only.' };
  if (!(await peutEchanger(a))) return { erreur: 'This member can no longer receive messages.' };
  if (!u.prenom) return { erreur: 'Add your first name in My account > Profile to send messages.' };
  if (!u.vraiAdmin && contientLien(corps)) return { erreur: 'Links are not allowed in messages.' };
  if (!u.vraiAdmin && !(await limiter(`messages:${u.id}`, 30, 600))) return { erreur: 'You’re sending a lot of messages in a short time. Try again in a few minutes.' };
  await ecrire(u.id, a, corps);
  revalidatePath('/messages', 'layout');
  return { n: (etat.n ?? 0) + 1 };
}
