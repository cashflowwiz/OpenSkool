'use server';
// Les gestes de la reprise d'un compte systeme.io. Chacun vérifie que c'est un administrateur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { siteDemo } from '@/lib/config';
import { studioOuvert } from '@/lib/outils';
import { ecrireReglage, lireReglage } from '@/lib/reglages';
import { essayerCle, formeDeCle } from './api';
import { commencer, confirmer, continuer, dernierPassage, interrompre } from './moteur';
import { LISTE_CHAPITRES, type Chapitre } from './phrases';

type Etat = { ok?: string; erreur?: string };
const adresse = async () => ((await studioOuvert()) ? '/studio/reprise' : '/admin/reprise');

// La clé collée, essayée puis gardée chiffrée. Laissée vide, celle qui est déjà gardée sert.
async function poserCle(f: FormData): Promise<string | null> {
  if (siteDemo()) return 'A demo can’t connect to a real account.';
  const collee = String(f.get('cle') ?? '').trim();
  if (collee && !formeDeCle(collee)) return 'This doesn’t look like a systeme.io key. Copy it again.';
  const cle = collee || (await lireReglage('SYSTEME_IO_API_KEY').catch(() => null));
  if (!cle) return 'Paste your systeme.io key.';
  const essai = await essayerCle(cle);
  if (essai === 'refusee') return 'systeme.io refused this key. It must be an API key, not an MCP key. Copy it again, or create a new one.';
  if (essai === 'muet') return 'systeme.io isn’t answering. Try again in a few minutes.';
  if (!collee) return null;
  try { await ecrireReglage('SYSTEME_IO_API_KEY', collee); } catch (e) {
    return (e as Error).message.startsWith('REGLAGES_CLE') ? 'The server is missing its encryption key: nothing was saved.' : 'The key could not be saved.';
  }
  return null;
}

export async function commencerReprise(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const tout = await studioOuvert(), voulus = f.getAll('chapitre');
  const chapters: Chapitre[] = LISTE_CHAPITRES.filter((c) => voulus.includes(c) && (tout || c === 'courses'));
  const agreed_emails = f.get('accord_emails') === 'on', agreed_pages = f.get('accord_pages') === 'on';
  if (!chapters.length) return { erreur: 'Choose what to bring over.' };
  if ((chapters.includes('contacts') || chapters.includes('courses')) && !agreed_emails) return { erreur: 'Confirm that these people agreed to receive emails from you.' };
  if (chapters.includes('funnels') && !agreed_pages) return { erreur: 'Confirm that the pages are yours.' };
  const erreur = await poserCle(f);
  if (erreur) return { erreur };
  if (!(await commencer({ chapters, agreed_emails, agreed_pages }))) return { erreur: 'An import is already running.' };
  redirect(await adresse());
}

/** Reprend un passage arrêté, avec une nouvelle clé si l'ancienne ne marchait plus. */
export async function continuerReprise(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const p = await dernierPassage();
  if (!p || p.status !== 'stopped') return { erreur: 'This import isn’t waiting anymore.' };
  if (!p.confirmed_at) { const erreur = await poserCle(f); if (erreur) return { erreur }; }
  if (!(await continuer(p.id))) return { erreur: 'This import can’t continue. Start a new one.' };
  redirect(await adresse());
}

export async function confirmerReprise(f: FormData): Promise<void> {
  await exigerAdmin();
  await confirmer(String(f.get('id') ?? ''));
  revalidatePath(await adresse());
}
export async function interrompreReprise(f: FormData): Promise<void> {
  await exigerAdmin();
  await interrompre(String(f.get('id') ?? ''));
  revalidatePath(await adresse());
}
export async function oublierCle(): Promise<void> {
  await exigerAdmin();
  await ecrireReglage('SYSTEME_IO_API_KEY', null);
  revalidatePath(await adresse());
}
