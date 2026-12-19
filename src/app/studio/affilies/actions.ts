'use server';
import { revalidatePath } from 'next/cache';
import { q, one } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { normaliserEmail } from '@/lib/securite';
import { enregistrerContact } from '@/lib/studio/contacts';
import { creerAffilie, prevenirValide, type Affilie } from '@/lib/studio/affiliation/affilies';
import { ecrireProgramme } from '@/lib/studio/affiliation/programme';
import { verser } from '@/lib/studio/affiliation/commissions';

export interface Etat { ok?: string; erreur?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' && UUID.test(v) ? v : null; };
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);
const entier = (f: FormData, k: string, min: number, max: number) => { const n = Number(txt(f, k, 10)); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

export async function enregistrerProgramme(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const type = txt(f, 'type', 10) === 'fixed' ? 'fixed' : 'percent';
  const value = Number(txt(f, 'value', 12).replace(',', '.'));
  if (!Number.isFinite(value) || value < 0 || (type === 'percent' && value > 100)) return { erreur: type === 'percent' ? 'The commission is a percentage between 0 and 100.' : 'The commission is not valid.' };
  const jours_cookie = entier(f, 'jours_cookie', 1, 365), jours_attente = entier(f, 'jours_attente', 0, 365);
  if (jours_cookie === null) return { erreur: 'A link is remembered between 1 and 365 days.' };
  if (jours_attente === null) return { erreur: 'The waiting time is between 0 and 365 days.' };
  await ecrireProgramme({ actif: f.get('actif') === 'on', commission: { type, value, recurring: f.get('recurring') === 'on' }, jours_cookie, jours_attente, validation: f.get('validation') === 'on', conditions: txt(f, 'conditions', 10_000) });
  revalidatePath('/studio/affilies');
  return { ok: 'Saved.' };
}

export async function ajouterAffilie(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const email = normaliserEmail(f.get('email'));
  if (!email) return { erreur: 'This email address is not valid.' };
  // Vérifié avant d'enregistrer : un ajout refusé ne doit pas changer le nom du contact.
  if (await one(`select 1 from affiliates a join contacts c on c.id = a.contact_id where c.email = $1 and c.deleted_at is null`, [email])) return { erreur: 'This person is already an affiliate.' };
  const { contact } = await enregistrerContact({ email, first_name: txt(f, 'first_name', 80), last_name: txt(f, 'last_name', 80), source: 'manual' });
  const { affilie, cree } = await creerAffilie(contact, { statut: 'active' });
  if (!cree) return { erreur: 'This person is already an affiliate.' };
  await prevenirValide(affilie);
  revalidatePath('/studio/affilies');
  return { ok: 'Affiliate added. They receive their link by email.' };
}

export async function changerStatut(f: FormData): Promise<void> {
  await exigerAdmin();
  const a = id(f, 'id'), vers = txt(f, 'vers', 10);
  if (!a || !['active', 'blocked'].includes(vers)) return;
  const avant = await one<Affilie>(`select id, contact_id, code, status, payout_email, created_at from affiliates where id = $1`, [a]);
  if (!avant || avant.status === vers) return;
  await q(`update affiliates set status = $2 where id = $1`, [a, vers]);
  if (vers === 'blocked') await q(`delete from affiliate_sessions where affiliate_id = $1`, [a]);
  if (avant.status === 'pending' && vers === 'active') await prevenirValide({ ...avant, status: 'active' });
  revalidatePath('/studio/affilies');
}

export async function annulerCommission(f: FormData): Promise<void> {
  await exigerAdmin();
  const c = id(f, 'id');
  if (c) await q(`update commissions set status = 'canceled' where id = $1 and status in ('pending','approved') and amount_cents > 0`, [c]);
  revalidatePath('/studio/affilies');
}

export async function marquerVerse(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const a = id(f, 'id'), devise = txt(f, 'currency', 3), attendu = entier(f, 'du', 1, 2_000_000_000);
  if (!a || !/^[A-Z]{3}$/.test(devise) || !attendu) return { erreur: 'This payout is not valid.' };
  const r = await verser(a, devise, attendu, txt(f, 'note', 200) || null);
  revalidatePath('/studio/affilies');
  return r === 'ok' ? { ok: 'Payout recorded.' } : { erreur: 'The amount due has changed. Check it and try again.' };
}
