'use server';
// Les actions des offres, des prix et des coupons. Chacune revérifie le droit.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { q, one } from '@/lib/db';
import { lireChampImage } from '@/lib/images';
import { enCentimes } from '@/lib/studio/argent';
import { ajouterPrix, creerOffre, ecrireCoupon, lireDons, lireOffre, lirePrix, modifierPrix } from '@/lib/studio/ventes/catalogue';
import { ErreurVente } from '@/lib/studio/ventes/fournisseurs/types';
import { estUuid } from '@/lib/studio/ventes/lecture';

export interface Etat { ok?: string; erreur?: string }
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);

async function tenter(fn: () => Promise<Etat>): Promise<Etat> {
  try { return await fn(); } catch (e) { if (e instanceof ErreurVente) return { erreur: e.message }; throw e; }
}
async function offreDe(f: FormData) {
  const o = await lireOffre(txt(f, 'offre', 40));
  if (!o) throw new ErreurVente('This offer no longer exists.');
  return o;
}

export async function nouvelleOffre(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const nom = txt(f, 'name');
  if (!nom) return { erreur: 'Name your offer.' };
  let id = '';
  const r = await tenter(async () => { id = await creerOffre(nom, lirePrix(f)); return {}; });
  if (!id) return r;
  redirect(`/studio/offres/${id}?onglet=access`);
}

export async function enregistrerDetails(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const o = await offreDe(f);
    const nom = txt(f, 'name');
    if (!nom) return { erreur: 'Name your offer.' };
    const image = await lireChampImage(f, 'image');
    if ('erreur' in image) return { erreur: image.erreur };
    await q(`update offers set name = $2, description = $3, image_url = $4, kind = $5 where id = $1`, [o.id, nom, txt(f, 'description', 5000), image.url, f.get('kind') === 'physical' ? 'physical' : 'digital']);
    revalidatePath(`/studio/offres/${o.id}`);
    return { ok: 'Saved.' };
  });
}

export async function nouveauPrix(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const o = await offreDe(f);
    await ajouterPrix(o.id, lirePrix(f));
    revalidatePath(`/studio/offres/${o.id}`);
    return { ok: 'Price added.' };
  });
}

export async function changerPrix(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const id = txt(f, 'prix', 40);
    if (!estUuid(id)) return { erreur: 'This price no longer exists.' };
    const r = await modifierPrix(id, lirePrix(f));
    revalidatePath('/studio/offres', 'layout');
    return { ok: r === 'remplace' ? 'New price in place.' : 'Saved.' };
  });
}

export async function archiverPrix(f: FormData): Promise<void> {
  await exigerAdmin();
  const id = txt(f, 'prix', 40);
  if (estUuid(id)) await q(`update prices set archived_at = case when $2 then now() else null end where id = $1`, [id, f.get('vers') !== 'actif']);
  revalidatePath('/studio/offres', 'layout');
}

export async function enregistrerAcces(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const o = await offreDe(f);
    await q(`update offers set grants = $2::text::jsonb where id = $1`, [o.id, JSON.stringify(await lireDons(f))]);
    revalidatePath(`/studio/offres/${o.id}`);
    return { ok: 'Saved. New buyers get this.' };
  });
}

export async function enregistrerLimite(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const o = await offreDe(f);
    const brut = txt(f, 'sales_limit', 9);
    if (brut && !/^[1-9]\d{0,8}$/.test(brut)) return { erreur: 'Enter a number of sales, or leave it empty.' };
    await q(`update offers set sales_limit = $2 where id = $1`, [o.id, brut ? Number(brut) : null]);
    revalidatePath(`/studio/offres/${o.id}`);
    return { ok: 'Saved.' };
  });
}

// Un montant fixe s'écrit dans la devise de l'offre (20 pour 20 $), comme le réglage du programme d'affiliation.
export async function enregistrerCommission(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const o = await offreDe(f);
    const type = txt(f, 'type', 10);
    let commission: object | null = null;
    if (type === 'percent' || type === 'fixed') {
      const cents = enCentimes(txt(f, 'value', 12));
      const value = cents === null ? NaN : cents / 100;
      if (!(value >= 0) || (type === 'percent' && value > 100)) return { erreur: type === 'percent' ? 'Enter a percentage between 0 and 100.' : 'Enter an amount, like 20.' };
      commission = { type, value, recurring: f.get('recurring') === 'on' };
    }
    await q(`update offers set commission = $2::text::jsonb where id = $1`, [o.id, commission ? JSON.stringify(commission) : null]);
    revalidatePath(`/studio/offres/${o.id}`);
    return { ok: 'Saved. It applies to the next payments.' };
  });
}

export async function archiverOffre(f: FormData): Promise<void> {
  await exigerAdmin();
  const id = txt(f, 'offre', 40), actif = f.get('vers') === 'actif';
  if (estUuid(id)) await q(`update offers set archived_at = case when $2 then null else now() end where id = $1`, [id, actif]);
  revalidatePath('/studio/offres', 'layout');
  redirect(actif ? `/studio/offres/${id}` : '/studio/offres');
}

export async function nouveauCoupon(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => { await ecrireCoupon(null, f, fuseau()); revalidatePath('/studio/offres'); return { ok: 'Coupon added.' }; });
}
export async function changerCoupon(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return tenter(async () => {
    const id = txt(f, 'coupon', 40);
    if (!estUuid(id) || !(await one(`select 1 from coupons where id = $1`, [id]))) return { erreur: 'This coupon no longer exists.' };
    await ecrireCoupon(id, f, fuseau());
    revalidatePath('/studio/offres');
    return { ok: 'Saved.' };
  });
}
export async function archiverCoupon(f: FormData): Promise<void> {
  await exigerAdmin();
  const id = txt(f, 'coupon', 40);
  if (estUuid(id)) await q(`update coupons set archived_at = case when $2 then null else now() end where id = $1`, [id, f.get('vers') === 'actif']);
  revalidatePath('/studio/offres');
}
