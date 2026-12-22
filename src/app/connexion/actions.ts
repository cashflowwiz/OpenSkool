'use server';
import { redirect } from 'next/navigation';
import { consommerLien, demanderConnexion, ouvrirSession, verifierCode, fermerSession } from '@/lib/auth';
import { cheminSur, normaliserEmail, ipDe, limiter } from '@/lib/securite';
import { headers } from 'next/headers';
import { creerUtilisateur } from '@/lib/auth';
import { one } from '@/lib/db';
import { adminParCode } from '@/lib/installation';
import { invitationDuJeton, accepterInvitation, etat as etatInvitation } from '@/lib/invitations';

export interface EtatConnexion { etape: 'email' | 'code'; email: string; erreur?: string; info?: string }

// Une seule action pour les deux étapes : demander un e-mail (ou le renvoyer), puis valider le code.
export async function connexion(etat: EtatConnexion, f: FormData): Promise<EtatConnexion> {
  const suite = cheminSur(f.get('suite'), '/accueil');
  if (f.get('intent') === 'code') {
    const r = await verifierCode(etat.email, String(f.get('code') ?? ''));
    if (!r.ok) {
      const erreur = r.raison === 'trop' ? 'Too many attempts. Try again in fifteen minutes.'
        : 'Wrong or expired code. Check the latest email you received, or request a new one.';
      return { ...etat, erreur, info: undefined };
    }
    await ouvrirSession(r.userId);
    // Arrivé par une invitation : l'accès s'ouvre dès l'adresse vérifiée.
    const inv = await invitationDuJeton(f.get('invitation'));
    if (inv) {
      const u = await one<{ id: string; email: string }>(`select id, email from users where id = $1`, [r.userId]);
      if (u && ['ok', 'deja'].includes(await accepterInvitation(inv, u))) redirect('/accueil');
    }
    redirect(suite);
  }
  const email = String(f.get('email') ?? etat.email).trim();
  // Un lien d'invitation ouvert crée le compte de la personne, sans accès : l'accès ne s'ouvrira qu'au code.
  const inv = await invitationDuJeton(f.get('invitation'));
  const adresse = normaliserEmail(email);
  if (inv && adresse && etatInvitation(inv) === 'ouverte' && (await limiter(`invitation-ip:${ipDe(await headers())}`, 10, 900))
      && !(await one(`select 1 from users where email = $1`, [adresse]))) {
    await creerUtilisateur(adresse, null);
  }
  const r = await demanderConnexion(email, suite);
  if (r.resultat === 'trop') return { etape: etat.etape, email, erreur: 'Too many requests. Wait a few minutes before trying again.' };
  if (!r.email) return { etape: 'email', email, erreur: 'This email address doesn\'t look valid.' };
  return { etape: 'code', email: r.email, info: f.get('intent') === 'renvoi' ? 'A new email is on its way.' : undefined };
}

// Un site qui ne peut pas encore envoyer d'e-mail : son administrateur entre avec le code d'installation.
export async function connexionParCode(_: { erreur?: string }, f: FormData): Promise<{ erreur?: string }> {
  if (!(await limiter(`installation:${ipDe(await headers())}`, 10, 900))) return { erreur: 'Too many attempts. Try again in fifteen minutes.' };
  const userId = await adminParCode(f.get('email'), String(f.get('code') ?? '').slice(0, 40));
  if (!userId) return { erreur: 'Wrong email or setup code.' };
  await ouvrirSession(userId);
  redirect(cheminSur(f.get('suite'), '/accueil'));
}

export async function connecterParLien(f: FormData): Promise<void> {
  const suite = cheminSur(f.get('suite'), '/accueil');
  const userId = await consommerLien(f.get('t'));
  if (!userId) redirect('/connexion?erreur=lien');
  await ouvrirSession(userId);
  redirect(suite);
}

export async function deconnexion(): Promise<void> {
  await fermerSession();
  redirect('/connexion');
}
