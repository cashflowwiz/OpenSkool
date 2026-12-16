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
  if (!UUID.test(a) || a === u.id) return { erreur: 'Ce membre n’existe pas.' };
  if (!corps) return { erreur: 'Le message est vide.' };
  if (corps.length > 3000) return { erreur: 'Le message dépasse 3 000 caractères.' };
  if (!(await peutEchanger(u.id))) return { erreur: 'Les messages sont réservés aux membres.' };
  if (!(await peutEchanger(a))) return { erreur: 'Ce membre ne peut plus recevoir de messages.' };
  if (!u.prenom) return { erreur: 'Ajoutez votre prénom dans Mon compte, onglet Profil, pour écrire.' };
  if (!u.vraiAdmin && contientLien(corps)) return { erreur: 'Les liens ne sont pas autorisés dans les messages.' };
  if (!u.vraiAdmin && !(await limiter(`messages:${u.id}`, 30, 600))) return { erreur: 'Vous écrivez beaucoup en peu de temps. Réessayez dans quelques minutes.' };
  await ecrire(u.id, a, corps);
  revalidatePath('/messages', 'layout');
  return { n: (etat.n ?? 0) + 1 };
}
