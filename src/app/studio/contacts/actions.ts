'use server';
// Les actions de l'écran Contacts. Chacune revérifie le droit : la page qui montre le bouton ne suffit jamais.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, one } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { normaliserEmail } from '@/lib/securite';
import { enregistrerContact, contactParId, ajouterTag, retirerTag, effacerContact, changerStatutEmail, changerStatutSms } from '@/lib/studio/contacts';
import { normaliserTelephone } from '@/lib/studio/telephone';
import { champsPersonnalises, lireValeur } from '@/lib/studio/contacts-outils/champs';
import { importerContacts } from '@/lib/studio/contacts-outils/import';
import { emettre } from '@/lib/studio/evenements';
import { inscrireSequence } from '@/lib/studio/messages/sequences';

export interface Etat { ok?: string; erreur?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' && UUID.test(v) ? v : null; };
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? '').trim().slice(0, max);
const TEL = 'Write the phone number with its country code, like +44 7700 900123.';

export async function creerContact(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const email = txt(f, 'email', 254), tel = txt(f, 'phone', 40);
  if (!email && !tel) return { erreur: 'Enter an email address or a phone number.' };
  if (email && !normaliserEmail(email)) return { erreur: 'This email address is not valid.' };
  const phone = tel ? normaliserTelephone(tel) : null;
  if (tel && !phone) return { erreur: TEL };
  const { contact, cree } = await enregistrerContact({ email, phone, first_name: txt(f, 'first_name', 80), last_name: txt(f, 'last_name', 80), source: 'manual' });
  const t = txt(f, 'tag', 60);
  if (t) await ajouterTag(contact.id, { name: t });
  revalidatePath('/studio/contacts');
  return { ok: cree ? 'Contact added.' : 'This contact already existed: it was completed.' };
}

export async function modifierContact(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const c = await contactParId(String(f.get('id') ?? ''));
  if (!c) return { erreur: 'This contact no longer exists.' };
  const emailBrut = txt(f, 'email', 254), tel = txt(f, 'phone', 40);
  const email = emailBrut ? normaliserEmail(emailBrut) : null;
  if (emailBrut && !email) return { erreur: 'This email address is not valid.' };
  const phone = tel ? normaliserTelephone(tel) : null;
  if (tel && !phone) return { erreur: TEL };
  if (!email && !phone) return { erreur: 'Keep an email address or a phone number.' };
  if (email && email !== c.email && await one(`select 1 from contacts where email = $1 and id <> $2`, [email, c.id])) return { erreur: 'Another contact already has this email address.' };
  const champs: Record<string, unknown> = {};
  for (const ch of await champsPersonnalises()) {
    const v = lireValeur(ch, f.get(`champ_${ch.key}`));
    if (v === undefined) return { erreur: `“${ch.label}” is not valid.` };
    champs[ch.key] = v;
  }
  const prenom = txt(f, 'first_name', 80) || null, nom = txt(f, 'last_name', 80) || null;
  const changes = [email !== c.email && 'email', phone !== c.phone && 'phone', prenom !== c.first_name && 'first_name', nom !== c.last_name && 'last_name',
    ...Object.keys(champs).map((k) => JSON.stringify(champs[k] ?? null) !== JSON.stringify(c.fields?.[k] ?? null) && k)].filter((x): x is string => Boolean(x));
  if (changes.length === 0) return { ok: 'Nothing to change.' };
  // Une nouvelle adresse repart comme valide ; un nouveau numéro repart sans accord SMS.
  await q(
    `update contacts set email = $2, phone = $3, first_name = $4, last_name = $5, fields = fields || $6::jsonb, updated_at = now(),
       email_status = case when $2::text is distinct from email and email_status = 'bounced' then 'active' else email_status end,
       sms_status = case when $3::text is distinct from phone then 'none' else sms_status end
     where id = $1`, [c.id, email, phone, prenom, nom, JSON.stringify(champs)]);
  await emettre(c.id, 'contact.updated', { fields: changes });
  revalidatePath(`/studio/contacts/${c.id}`);
  return { ok: 'Saved.' };
}

export async function ajouterTagAction(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const c = id(f, 'id'), name = txt(f, 'tag', 60);
  if (!c || !name) return { erreur: 'Enter a tag.' };
  await ajouterTag(c, { name });
  revalidatePath(`/studio/contacts/${c}`);
  return {};
}

export async function retirerTagAction(f: FormData): Promise<void> {
  await exigerAdmin();
  const c = id(f, 'id'), t = id(f, 'tag');
  if (c && t) { await retirerTag(c, t); revalidatePath(`/studio/contacts/${c}`); }
}

export async function noter(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const c = id(f, 'id'), text = txt(f, 'text', 2000);
  if (!c || !text) return { erreur: 'Write a note first.' };
  await emettre(c, 'note.added', { text }, { diffuser: false });
  revalidatePath(`/studio/contacts/${c}`);
  return {};
}

export async function changerAccord(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const c = id(f, 'id'), vers = txt(f, 'vers', 20);
  if (!c) return;
  if (vers === 'email_non') await changerStatutEmail(c, 'unsubscribed', { source: `studio:${a.id}` });
  if (vers === 'sms_non') await changerStatutSms(c, 'opted_out', { source: `studio:${a.id}` });
  revalidatePath(`/studio/contacts/${c}`);
}

export async function mettreEnSequence(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const c = id(f, 'id'), s = id(f, 'sequence');
  if (!c || !s) return { erreur: 'Choose a sequence.' };
  const entre = await inscrireSequence(c, s);
  revalidatePath(`/studio/contacts/${c}`);
  return entre ? { ok: 'Added to the sequence.' } : { erreur: 'This contact is already in this sequence, or cannot receive it.' };
}

export async function supprimerContact(f: FormData): Promise<void> {
  await exigerAdmin();
  const c = id(f, 'id');
  if (c && !(await effacerContact(c))) redirect(`/studio/contacts/${c}`);
  revalidatePath('/studio/contacts');
  redirect('/studio/contacts');
}

export async function enLot(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const ids = f.getAll('c').filter((v): v is string => typeof v === 'string' && UUID.test(v)).slice(0, 200);
  const geste = txt(f, 'geste', 20), tag = txt(f, 'tag', 60);
  if (ids.length === 0) return { erreur: 'Select at least one contact.' };
  const nombre = (x: number) => `${x} ${x > 1 ? 'contacts' : 'contact'}`;
  if (geste === 'supprimer') {
    let restent = 0;
    for (const c of ids) if (!(await effacerContact(c))) restent++;
    revalidatePath('/studio/contacts');
    const faits = ids.length - restent;
    const suite = `${nombre(restent)} still ${restent > 1 ? 'have' : 'has'} payments to come. End ${restent > 1 ? 'their subscriptions' : 'the subscription'} before you delete them.`;
    return !restent ? { ok: `${nombre(faits)} deleted.` } : faits ? { ok: `${nombre(faits)} deleted. ${suite}` } : { erreur: suite };
  } else {
    if (!tag) return { erreur: 'Enter a tag.' };
    if (geste === 'retirer') {
      const t = await one<{ id: string }>(`select id from tags where lower(name) = lower($1)`, [tag]);
      if (!t) return { erreur: `No tag is named “${tag}”.` };
      for (const c of ids) await retirerTag(c, t.id);
    } else for (const c of ids) await ajouterTag(c, { name: tag });
  }
  revalidatePath('/studio/contacts');
  return { ok: `Tag ${geste === 'retirer' ? 'removed from' : 'added to'} ${nombre(ids.length)}.` };
}

export async function importer(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const fichier = f.get('fichier');
  if (!(fichier instanceof File) || fichier.size === 0) return { erreur: 'Choose a CSV file.' };
  if (fichier.size > 4e6) return { erreur: 'This file is larger than 4 MB. Split it and import each part.' };
  if (f.get('accord') !== 'on') return { erreur: 'Confirm that these people agreed to hear from you.' };
  const r = await importerContacts(await fichier.text(), { tag: txt(f, 'tag', 60), indicatif: txt(f, 'indicatif', 5) });
  if (r.erreur) return { erreur: r.erreur };
  revalidatePath('/studio/contacts');
  const attente = r.attente ? ` ${r.attente} of the people added won’t get your newsletters: the file doesn’t clearly say that they subscribed.` : '';
  return { ok: `${r.lus} rows read: ${r.crees} added, ${r.completes} completed, ${r.ignores} skipped (no valid email or phone).${attente}` };
}

export async function renommerTag(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const t = id(f, 'id'), name = txt(f, 'name', 60);
  if (!t || !name) return { erreur: 'A tag needs a name.' };
  if (await one(`select 1 from tags where lower(name) = lower($1) and id <> $2`, [name, t])) return { erreur: 'Another tag already has this name.' };
  await q(`update tags set name = $2 where id = $1`, [t, name]);
  revalidatePath('/studio/contacts');
  return { ok: 'Saved.' };
}

export async function creerTag(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const name = txt(f, 'name', 60);
  if (!name) return { erreur: 'A tag needs a name.' };
  if (await one(`select 1 from tags where lower(name) = lower($1)`, [name])) return { erreur: 'This tag already exists.' };
  await q(`insert into tags (name) values ($1) on conflict do nothing`, [name]);
  revalidatePath('/studio/contacts');
  return { ok: 'Tag added.' };
}

export async function supprimerTag(f: FormData): Promise<void> {
  await exigerAdmin();
  const t = id(f, 'id');
  if (t) await q(`delete from tags where id = $1`, [t]);
  revalidatePath('/studio/contacts');
}
