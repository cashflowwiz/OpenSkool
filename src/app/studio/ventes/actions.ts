'use server';
// Les actions sur les commandes, les abonnements et les réglages de paiement. Chacune revérifie le droit.
import { revalidatePath } from 'next/cache';
import { exigerAdmin } from '@/lib/auth';
import { enCentimes } from '@/lib/studio/argent';
import { resilierAbonnement } from '@/lib/studio/ventes/abonnements';
import { ouvrirAbonnements } from '@/lib/studio/ventes/confirmation';
import { ErreurVente } from '@/lib/studio/ventes/fournisseurs/types';
import { estUuid } from '@/lib/studio/ventes/lecture';
import { cleStripe, cleWhop, DEVISES, ecrireReglagesVentes, UN_CLIC } from '@/lib/studio/ventes/reglages';
import { rembourser } from '@/lib/studio/ventes/remboursements';

export interface Etat { ok?: string; erreur?: string }
const PRESTATAIRE = 'Your payment provider didn’t answer. Try again in a moment.';

async function tenter(fn: () => Promise<Etat>): Promise<Etat> {
  try { return await fn(); } catch (e) {
    if (e instanceof ErreurVente) return { erreur: e.message };
    console.error('[ventes]', (e as Error).message);
    return { erreur: PRESTATAIRE };
  }
}

export async function rembourserDebit(_: Etat, f: FormData): Promise<Etat> {
  const moi = await exigerAdmin();
  return tenter(async () => {
    const debit = String(f.get('debit') ?? '');
    const parts = [];
    for (const [k, v] of f.entries()) {
      const ligne = k.startsWith('ligne_') ? k.slice(6) : null;
      if (!estUuid(ligne) || !String(v).trim()) continue;
      const cents = enCentimes(v);
      if (cents === null) return { erreur: 'Enter amounts like 49 or 49.50.' };
      parts.push({ sale_item_id: ligne, amount_cents: cents });
    }
    try {
      await rembourser(debit, parts, String(f.get('motif') ?? '').trim().slice(0, 300) || null, moi.id);
    } finally { revalidatePath('/studio/ventes', 'layout'); }
    return { ok: 'Refunded.' };
  });
}

export async function resilier(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const id = String(f.get('abonnement') ?? '');
    if (!estUuid(id)) return { erreur: 'This subscription no longer exists.' };
    await resilierAbonnement(id, f.get('quand') === 'maintenant' ? 'maintenant' : 'periode');
    revalidatePath('/studio/ventes', 'layout');
    return { ok: 'Done.' };
  });
}

export async function reessayerAbonnement(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const vente = String(f.get('vente') ?? '');
    if (estUuid(vente)) await ouvrirAbonnements(vente);
    revalidatePath('/studio/ventes', 'layout');
    return { ok: 'Subscription set up in Stripe.' };
  });
}

export async function enregistrerReglages(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const choix = f.get('fournisseur'), fournisseur = choix === 'stripe' || choix === 'whop' ? choix : 'test';
    const devise = String(f.get('devise') ?? ''), un_clic_minutes = Number(f.get('un_clic'));
    if (!DEVISES.includes(devise)) return { erreur: 'Choose a currency.' };
    if (!UN_CLIC.some(([m]) => m === un_clic_minutes)) return { erreur: 'Choose how long one-click offers stay open.' };
    if (fournisseur === 'stripe' && !(await cleStripe())) return { erreur: 'Add your Stripe keys first, in the Stripe tab.' };
    if (fournisseur === 'whop' && !(await cleWhop())) return { erreur: 'Add your Whop API key first, in the Whop tab.' };
    await ecrireReglagesVentes({ fournisseur, devise, un_clic_minutes });
    revalidatePath('/studio/ventes');
    return { ok: 'Saved.' };
  });
}
