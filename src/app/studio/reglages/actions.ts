'use server';
import { revalidatePath } from 'next/cache';
import { q, one } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { normaliserEmail } from '@/lib/securite';
import { slugifier } from '@/lib/format';
import { ecrireExpediteur } from '@/lib/studio/expediteur';

export interface Etat { ok?: string; erreur?: string }
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);
const TYPES = ['text', 'number', 'date', 'select', 'checkbox'];

export async function enregistrerExpediteur(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const email = txt(f, 'email', 254), repondre = txt(f, 'repondre_a', 254);
  if (email && !normaliserEmail(email)) return { erreur: 'The sender address is not valid.' };
  if (repondre && !normaliserEmail(repondre)) return { erreur: 'The reply address is not valid.' };
  await ecrireExpediteur({ nom: txt(f, 'nom', 80).replace(/["<>\r\n]/g, ''), email: normaliserEmail(email) ?? '', repondre_a: normaliserEmail(repondre) ?? '', adresse_postale: txt(f, 'adresse_postale', 300) });
  revalidatePath('/studio/reglages');
  return { ok: 'Saved.' };
}

const options = (f: FormData) => [...new Set(txt(f, 'options', 4000).split('\n').map((x) => x.trim().slice(0, 100)).filter(Boolean))].slice(0, 100);

export async function creerChamp(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const label = txt(f, 'label', 60), type = txt(f, 'type', 20);
  if (!label) return { erreur: 'A field needs a name.' };
  if (!TYPES.includes(type)) return { erreur: 'Choose a type.' };
  const opts = type === 'select' ? options(f) : [];
  if (type === 'select' && opts.length < 2) return { erreur: 'Write at least two choices, one per line.' };
  let base = slugifier(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 36) || 'field';
  if (['email', 'phone', 'first_name', 'last_name', 'unsubscribe_url'].includes(base)) base = `${base}_field`.slice(0, 40);
  let key = base;
  for (let n = 2; await one(`select 1 from contact_fields where key = $1`, [key]); n++) key = `${base}_${n}`;
  await q(`insert into contact_fields (key, label, type, options, position) values ($1,$2,$3,$4,(select coalesce(max(position),0)+1 from contact_fields))`, [key, label, type, JSON.stringify(opts)]);
  revalidatePath('/studio/reglages');
  return { ok: 'Field added.' };
}

export async function modifierChamp(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const key = txt(f, 'key', 40), label = txt(f, 'label', 60);
  const c = await one<{ type: string }>(`select type from contact_fields where key = $1`, [key]);
  if (!c || !label) return { erreur: 'A field needs a name.' };
  const opts = c.type === 'select' ? options(f) : [];
  if (c.type === 'select' && opts.length < 2) return { erreur: 'Write at least two choices, one per line.' };
  await q(`update contact_fields set label = $2, options = $3 where key = $1`, [key, label, JSON.stringify(opts)]);
  revalidatePath('/studio/reglages');
  return { ok: 'Saved.' };
}

export async function supprimerChamp(f: FormData): Promise<void> {
  await exigerAdmin();
  const key = txt(f, 'key', 40);
  await q(`delete from contact_fields where key = $1`, [key]);
  await q(`update contacts set fields = fields - $1::text where fields ? $1::text`, [key]);
  revalidatePath('/studio/reglages');
}
