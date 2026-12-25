'use server';
// Les gestes des écrans Emails et des envois SMS. Chacun vérifie que c'est un administrateur, et relit en base ce qu'il change.
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { exigerAdmin, type Utilisateur } from '@/lib/auth';
import { fuseau } from '@/lib/config';
import { envoyer } from '@/lib/mail';
import { limiter, normaliserEmail } from '@/lib/securite';
import { contactParEmail } from '@/lib/studio/contacts';
import { normaliserTelephone } from '@/lib/studio/telephone';
import { champsPersonnalises } from '@/lib/studio/contacts-outils/champs';
import * as B from '@/lib/studio/messages/broadcasts';
import * as E from '@/lib/studio/messages/edition';
import { composerEmail, contexteEmail } from '@/lib/studio/messages/envoi';
import { estHeure, lireDateLocale } from '@/lib/studio/messages/fuseaux';
import { rendreEmail } from '@/lib/studio/messages/rendu';
import { inscrireSequence, lireEtape, lireSequence, sortirSequence } from '@/lib/studio/messages/sequences';
import { valeursExemple } from '@/lib/studio/messages/variables';
import { siteUrl } from '@/lib/config';
import { composerEssai } from '@/lib/studio/sms/envoi';
import { LONGUEUR_MAX } from '@/lib/studio/sms/segments';
import { envoyerSms } from '@/lib/studio/sms/twilio';

export type Etat = { ok?: string; erreur?: string };

const texte = (f: FormData, nom: string, max: number) => String(f.get(nom) ?? '').replace(/\r\n/g, '\n').slice(0, max);
const ligne = (f: FormData, nom: string, max: number) => texte(f, nom, max).replace(/\s+/g, ' ').trim();
const raison = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.').slice(0, 300);
const chemin = (b: { id: string; channel: B.Canal }) => `/studio/${b.channel === 'sms' ? 'sms' : 'emails'}/broadcasts/${b.id}`;
const CORPS_MAX = 100_000;

// ── L'aperçu et les essais ──────────────────────────────────────────────────────────────────────────────────
// L'aperçu passe par la même fonction que l'envoi, avec un destinataire fictif.
export async function apercuEmail(m: { subject: string; preview: string; body_md: string; theme: 'light' | 'dark' }): Promise<{ subject: string; html: string }> {
  await exigerAdmin();
  const [ctx, champs] = await Promise.all([contexteEmail(), champsPersonnalises()]);
  const { subject, html } = rendreEmail({
    subject: String(m.subject ?? '').slice(0, 300), preview: String(m.preview ?? '').slice(0, 300), body_md: String(m.body_md ?? '').slice(0, CORPS_MAX),
    valeurs: { ...valeursExemple(champs), unsubscribe_url: siteUrl() }, marque: ctx.marque, site: siteUrl(),
    pied: { adresse: ctx.expediteur.adresse_postale.trim(), desinscription: siteUrl() }, theme: m.theme === 'dark' ? 'dark' : 'light',
  });
  return { subject, html };
}

async function essaiEmail(u: Utilisateur, m: { subject: string; preview: string; body_md: string }): Promise<Etat> {
  if (!m.subject.trim() || !m.body_md.trim()) return { erreur: 'Write a subject and a message first.' };
  if (!(await limiter(`essai-email:${u.id}`, 30, 3600))) return { erreur: 'Too many tests this hour. Try again later.' };
  try {
    const [ctx, champs] = await Promise.all([contexteEmail(), champsPersonnalises()]);
    const valeurs = { ...valeursExemple(champs), first_name: u.prenom || 'Alex', email: u.email };
    await envoyer(composerEmail(u.email, null, valeurs, { ...m, subject: `[Test] ${m.subject}`, kind: 'broadcast' }, ctx, null));
    return { ok: `Test sent to ${u.email}.` };
  } catch (e) { return { erreur: raison(e) }; }
}

async function essaiSms(u: Utilisateur, corps: string, vers: unknown): Promise<Etat> {
  const tel = normaliserTelephone(vers);
  if (!tel) return { erreur: 'Enter your phone number with its country code, like +44 7700 900123.' };
  if (!corps.trim()) return { erreur: 'Write a message first.' };
  if (!(await limiter(`essai-sms:${u.id}`, 10, 3600))) return { erreur: 'Too many tests this hour. Try again later.' };
  try {
    await envoyerSms(tel, await composerEssai(corps, tel, valeursExemple(await champsPersonnalises())), null);
    return { ok: `Test sent to ${tel}.` };
  } catch (e) { return { erreur: raison(e) }; }
}

// ── Les envois à une liste ──────────────────────────────────────────────────────────────────────────────────
export async function nouveauBroadcast(f: FormData): Promise<void> {
  await exigerAdmin();
  const channel = f.get('canal') === 'sms' ? 'sms' : 'email';
  redirect(chemin({ id: await B.creerBroadcast(channel), channel }));
}

export async function enregistrerTexte(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const b = await B.lireBroadcast(f.get('id'));
  if (!b) return { erreur: 'This broadcast no longer exists.' };
  const t = { subject: ligne(f, 'subject', 300), preview: ligne(f, 'preview', 300), body_md: texte(f, 'body_md', b.channel === 'sms' ? LONGUEUR_MAX : CORPS_MAX) };
  if (!(await B.ecrireTexte(b.id, t))) return { erreur: 'This broadcast is no longer a draft.' };
  revalidatePath(chemin(b));
  return { ok: 'Saved' };
}

// Enregistre les tags choisis et rend le nombre exact de destinataires. Null : l'envoi n'est plus un brouillon.
export async function enregistrerDestinataires(id: string, inclure: string[], exclure: string[]): Promise<number | null> {
  await exigerAdmin();
  const b = await B.lireBroadcast(id);
  const listes = [inclure, exclure].map((l) => (Array.isArray(l) ? l.slice(0, 500).map(String) : []));
  if (!b || !(await B.ecrireDestinataires(b.id, listes[0], listes[1]))) return null;
  revalidatePath(chemin(b));
  return B.compter(b.channel, listes[0], listes[1]);
}

export async function essaiBroadcast(_: Etat, f: FormData): Promise<Etat> {
  const u = await exigerAdmin();
  const b = await B.lireBroadcast(f.get('id'));
  if (!b) return { erreur: 'This broadcast no longer exists.' };
  return b.channel === 'sms' ? essaiSms(u, b.body_md, f.get('tel')) : essaiEmail(u, b);
}

export async function lancerBroadcast(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const b = await B.lireBroadcast(f.get('id'));
  if (!b || b.status !== 'draft') return { erreur: 'This broadcast has already been sent or scheduled.' };
  const m = await B.manques(b);
  if (m.length) return { erreur: m.join(' ') };
  const plusTard = f.get('quand') === 'plus-tard';
  const quand = plusTard ? lireDateLocale(String(f.get('date') ?? ''), fuseau()) : new Date();
  if (!quand) return { erreur: 'Choose a date and a time.' };
  if (plusTard && quand.getTime() < Date.now() - 60_000) return { erreur: 'This date has passed. Choose a later one.' };
  if (quand.getTime() > Date.now() + 366 * 86400e3) return { erreur: 'Choose a date within a year.' };
  // Le nombre confirmé à l'écran doit être celui qui part : la liste a pu changer entre-temps.
  const n = await B.compter(b.channel, b.include_tags, b.exclude_tags);
  if (!plusTard && n === 0) return { erreur: 'No one matches these recipients.' };
  if (!plusTard && n !== Number(f.get('attendu'))) { revalidatePath(chemin(b)); return { erreur: `The list just changed: ${n} ${n === 1 ? 'person' : 'people'} now. Confirm again.` }; }
  if (!(await B.programmer(b.id, quand))) return { erreur: 'This broadcast has already been sent or scheduled.' };
  redirect(chemin(b));
}

async function surBroadcast(f: FormData, geste: (b: B.Broadcast) => Promise<unknown>): Promise<B.Broadcast | null> {
  await exigerAdmin();
  const b = await B.lireBroadcast(f.get('id'));
  if (b) { await geste(b); revalidatePath(chemin(b)); }
  return b;
}
export async function annulerProgramme(f: FormData): Promise<void> { await surBroadcast(f, (b) => B.deprogrammer(b.id)); }
export async function arreterEnvoi(f: FormData): Promise<void> { await surBroadcast(f, (b) => B.arreter(b.id)); }
export async function dupliquerBroadcast(f: FormData): Promise<void> {
  let id: string | null = null;
  const b = await surBroadcast(f, async (x) => { id = await B.dupliquer(x.id); });
  if (b && id) redirect(chemin({ id, channel: b.channel }));
}
export async function supprimerBroadcast(f: FormData): Promise<void> {
  const b = await surBroadcast(f, (x) => B.supprimerBrouillon(x.id));
  redirect(b?.channel === 'sms' ? '/studio/sms?onglet=broadcasts' : '/studio/emails');
}

// ── Les séquences ───────────────────────────────────────────────────────────────────────────────────────────
const page = (id: string) => `/studio/emails/sequences/${id}`;

export async function creerSequence(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const nom = ligne(f, 'name', 120);
  if (!nom) return { erreur: 'Give your sequence a name.' };
  redirect(page(await E.creerSequence(nom)));
}

export async function reglerSequence(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id')), name = ligne(f, 'name', 120);
  if (!s) return { erreur: 'This sequence no longer exists.' };
  if (!name) return { erreur: 'Give your sequence a name.' };
  const arret = f.get('arret') ?? 'non', offres = f.getAll('offre').map(String);
  if (arret === 'offres' && !offres.length) return { erreur: 'Choose at least one offer.' };
  await E.reglerSequence(s.id, { name, stop_on_purchase: arret !== 'non', stop_offers: arret === 'offres' ? offres : [] });
  revalidatePath(page(s.id));
  return { ok: 'Saved.' };
}
export async function supprimerSequence(f: FormData): Promise<void> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id'));
  if (s) await E.supprimerSequence(s.id);
  redirect('/studio/emails?onglet=sequences');
}

export async function ajouterEtape(f: FormData): Promise<void> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id'));
  if (!s) redirect('/studio/emails?onglet=sequences');
  redirect(`${page(s.id)}/${await E.ajouterEtape(s.id, f.get('canal') === 'sms' ? 'sms' : 'email')}`);
}

const UNITES: Record<string, number> = { minutes: 1, hours: 60, days: 1440 };

export async function enregistrerEtape(_: Etat, f: FormData): Promise<Etat> {
  const u = await exigerAdmin();
  const e = await lireEtape(f.get('id'));
  if (!e || !(await lireSequence(e.sequence_id))) return { erreur: 'This step no longer exists.' };
  const t = { subject: ligne(f, 'subject', 300), preview: ligne(f, 'preview', 300), body_md: texte(f, 'body_md', e.channel === 'sms' ? LONGUEUR_MAX : CORPS_MAX) };
  // L'essai envoie ce qui est à l'écran, sans l'enregistrer.
  if (f.get('geste') === 'essai') return e.channel === 'sms' ? essaiSms(u, t.body_md, f.get('tel')) : essaiEmail(u, t);

  const n = Number(f.get('delai')), unite = UNITES[String(f.get('unite'))];
  if (!Number.isInteger(n) || n < 0 || !unite || n * unite > 366 * 1440) return { erreur: 'Enter a delay between 0 and 365 days.' };
  const heure = String(f.get('heure') ?? '').slice(0, 5);
  if (heure && !estHeure(heure)) return { erreur: 'Enter a valid time.' };
  const jours = [...new Set(f.getAll('jour').map(Number))].filter((j) => Number.isInteger(j) && j >= 0 && j <= 6).sort();
  if (!jours.length) return { erreur: 'Choose at least one sending day.' };
  const active = e.active || f.get('geste') === 'allumer';
  const manque = active ? E.incomplete({ channel: e.channel, ...t }) : null;
  if (manque) return { erreur: manque };
  await E.ecrireEtape(e, { ...t, delay_minutes: n * unite, send_time: heure || null, days: jours }, active);
  revalidatePath(page(e.sequence_id), 'layout');
  if (f.get('geste') === 'allumer') redirect(page(e.sequence_id));
  return { ok: 'Saved.' };
}

export async function basculerEtape(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const e = await lireEtape(f.get('id'));
  if (!e) return { erreur: 'This step no longer exists.' };
  const manque = e.active ? null : E.incomplete(e);
  if (manque) return { erreur: manque };
  await E.basculerEtape(e);
  revalidatePath(page(e.sequence_id));
  return {};
}
export async function deplacerEtape(f: FormData): Promise<void> {
  await exigerAdmin();
  const e = await lireEtape(f.get('id'));
  if (!e) return;
  await E.deplacerEtape(e, f.get('sens') === 'monter' ? -1 : 1);
  revalidatePath(page(e.sequence_id));
}
export async function supprimerEtape(f: FormData): Promise<void> {
  await exigerAdmin();
  const e = await lireEtape(f.get('id'));
  if (e) await E.supprimerEtape(e);
  redirect(e ? page(e.sequence_id) : '/studio/emails?onglet=sequences');
}
export async function relancerSequence(f: FormData): Promise<void> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id'));
  if (!s) return;
  await E.relancer(s.id);
  redirect(`${page(s.id)}?onglet=contacts`);
}

export async function ajouterInscrit(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id')), email = normaliserEmail(f.get('email'));
  if (!s) return { erreur: 'This sequence no longer exists.' };
  const c = email ? await contactParEmail(email) : null;
  if (!c) return { erreur: 'No contact has this email address.' };
  if (!(await inscrireSequence(c.id, s.id))) return { erreur: 'This contact is already in the sequence, has finished it, or is unsubscribed.' };
  revalidatePath(page(s.id));
  return { ok: 'Added.' };
}
export async function retirerInscrit(f: FormData): Promise<void> {
  await exigerAdmin();
  const s = await lireSequence(f.get('id'));
  if (!s) return;
  await sortirSequence(String(f.get('contact') ?? ''), s.id);
  revalidatePath(page(s.id));
}
