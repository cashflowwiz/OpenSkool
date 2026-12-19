'use server';
// Les actions de l'espace des affiliés : rejoindre, recevoir son lien, adresse de versement, sortir.
import { headers } from 'next/headers';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q } from '@/lib/db';
import { ipDe, limiter, normaliserEmail } from '@/lib/securite';
import { affilieConnecte, entrer, envoyerLien, rejoindre, sortir } from '@/lib/studio/affiliation/affilies';
import { lireProgramme } from '@/lib/studio/affiliation/programme';

export interface Etat { ok?: string; erreur?: string }
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);
const ENVOYE = 'Check your inbox: your link is on its way.';
const TROP = 'Too many attempts. Try again in 15 minutes.';

async function passe(email: string): Promise<boolean> {
  return (await limiter(`affilie-ip:${ipDe(await headers())}`, 10, 900)) && (await limiter(`affilie-email:${email}`, 4, 900));
}

export async function demanderLien(_: Etat, f: FormData): Promise<Etat> {
  const email = normaliserEmail(f.get('email'));
  if (!email) return { erreur: 'This email address is not valid.' };
  if (!(await passe(email))) return { erreur: TROP };
  after(() => envoyerLien(email).catch((e) => console.error('[affiliation] email not sent:', (e as Error).message)));
  return { ok: ENVOYE };
}

export async function candidater(_: Etat, f: FormData): Promise<Etat> {
  if (txt(f, 'website')) return { ok: ENVOYE };
  const p = await lireProgramme();
  if (!p.actif) return { erreur: 'This program is closed.' };
  const email = normaliserEmail(f.get('email')), prenom = txt(f, 'first_name', 80), versement = txt(f, 'payout_email', 254);
  if (!prenom) return { erreur: 'Enter your first name.' };
  if (!email) return { erreur: 'This email address is not valid.' };
  if (versement && !normaliserEmail(versement)) return { erreur: 'The PayPal address is not valid.' };
  if (p.conditions && f.get('conditions') !== 'on') return { erreur: 'Accept the terms to join.' };
  if (!(await passe(email))) return { erreur: TROP };
  await rejoindre({ email, first_name: prenom, last_name: txt(f, 'last_name', 80), payout_email: normaliserEmail(versement) });
  return { ok: ENVOYE };
}

export async function ouvrir(f: FormData): Promise<void> {
  redirect((await entrer(String(f.get('t') ?? ''))) ? '/affiliation' : '/affiliation?lien=expire');
}

export async function changerVersement(_: Etat, f: FormData): Promise<Etat> {
  const a = await affilieConnecte();
  if (!a) return { erreur: 'Your session has ended. Ask for a new link.' };
  const email = normaliserEmail(f.get('payout_email'));
  if (!email) return { erreur: 'This email address is not valid.' };
  await q(`update affiliates set payout_email = $2 where id = $1`, [a.id, email]);
  revalidatePath('/affiliation');
  return { ok: 'Saved.' };
}

export async function quitter(): Promise<void> {
  await sortir();
  redirect('/affiliation');
}
