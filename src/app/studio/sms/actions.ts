'use server';
// Les gestes de l'écran SMS : répondre, régler Twilio, l'expéditeur et les heures. Chacun vérifie que c'est un administrateur.
import { revalidatePath } from 'next/cache';
import { exigerAdmin } from '@/lib/auth';
import { ecrireReglage, reglagePose } from '@/lib/reglages';
import { normaliserTelephone } from '@/lib/studio/telephone';
import { estUuid } from '@/lib/studio/messages/liens';
import { envoyerSmsAuContact } from '@/lib/studio/sms/envoi';
import { marquerLus } from '@/lib/studio/sms/fils';
import { PAYS_FERIES, regleValide, type RegleHeures } from '@/lib/studio/sms/heures';
import { PAYS } from '@/lib/studio/sms/pays';
import { ecrireExpediteurSms, ecrireHeures, lireExpediteurSms, lireHeures } from '@/lib/studio/sms/reglages';
import { LONGUEUR_MAX } from '@/lib/studio/sms/segments';
import { verifierConnexion } from '@/lib/studio/sms/twilio';

export type Etat = { ok?: string; erreur?: string; n?: number };
const lire = (f: FormData, nom: string) => String(f.get(nom) ?? '').trim();

// ── Les conversations ───────────────────────────────────────────────────────────────────────────────────────
export async function repondre(e: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const contact = lire(f, 'contact'), corps = String(f.get('corps') ?? '').trim().slice(0, LONGUEUR_MAX), cle = lire(f, 'cle');
  if (!estUuid(contact)) return { ...e, erreur: 'This contact no longer exists.' };
  if (!corps) return { ...e, erreur: 'Write a message first.' };
  const r = await envoyerSmsAuContact(contact, { body: corps, kind: 'reply', cle: /^[0-9a-f-]{36}:\d{1,6}$/.test(cle) ? `reponse:${cle}` : undefined });
  revalidatePath('/studio/sms');
  if (r.statut !== 'sent') return { ...e, erreur: r.raison ?? 'The message was not sent.' };
  return { n: (e.n ?? 0) + 1 };
}
export async function marquerFilLu(contact: string): Promise<void> {
  await exigerAdmin();
  if (!estUuid(contact)) return;
  await marquerLus(contact);
  revalidatePath('/studio/sms');
}

// ── Le compte Twilio ────────────────────────────────────────────────────────────────────────────────────────
export async function enregistrerCles(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const sid = lire(f, 'sid'), token = lire(f, 'token');
  if (!sid && !token) return { erreur: 'Paste your Account SID and Auth Token.' };
  if (sid && !/^AC[0-9a-f]{32}$/i.test(sid)) return { erreur: 'An Account SID starts with AC and has 34 characters.' };
  if (token && !/^[0-9a-f]{32}$/i.test(token)) return { erreur: 'An Auth Token has 32 characters.' };
  if (!sid && !(await reglagePose('TWILIO_ACCOUNT_SID'))) return { erreur: 'Paste your Account SID too.' };
  if (!token && !(await reglagePose('TWILIO_AUTH_TOKEN'))) return { erreur: 'Paste your Auth Token too.' };
  try {
    if (sid) await ecrireReglage('TWILIO_ACCOUNT_SID', sid);
    if (token) await ecrireReglage('TWILIO_AUTH_TOKEN', token);
  } catch (e) { return { erreur: e instanceof Error ? e.message : 'The keys could not be saved.' }; }
  revalidatePath('/studio/sms');
  const v = await verifierConnexion();
  return 'ok' in v ? { ok: v.ok } : { erreur: `Saved. ${v.erreur}` };
}
export async function verifier(): Promise<Etat> {
  await exigerAdmin();
  return verifierConnexion();
}
export async function deconnecter(): Promise<void> {
  await exigerAdmin();
  await ecrireReglage('TWILIO_ACCOUNT_SID', null);
  await ecrireReglage('TWILIO_AUTH_TOKEN', null);
  revalidatePath('/studio/sms');
}

export async function enregistrerExpediteur(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const e = { ...(await lireExpediteurSms()) }, mode = lire(f, 'mode');
  if (mode === 'numero') {
    const brut = lire(f, 'numero'), n = /^\d{5,6}$/.test(brut) ? brut : normaliserTelephone(brut);
    if (!n) return { erreur: 'Enter your Twilio number with its country code, like +1 415 555 0100.' };
    e.numero = n;
  } else if (mode === 'nom') {
    const n = lire(f, 'nom');
    if (!/^(?=.*[A-Za-z])[A-Za-z0-9 +&_-]{3,11}$/.test(n)) return { erreur: 'Use 3 to 11 letters or numbers, with at least one letter.' };
    e.nom = n;
  } else if (mode === 'service') {
    const n = lire(f, 'service');
    if (!/^MG[0-9a-f]{32}$/i.test(n)) return { erreur: 'A Messaging Service SID starts with MG and has 34 characters.' };
    e.service = n;
    e.reponses = f.get('reponses') === 'on';
  } else return { erreur: 'Choose a sender.' };
  await ecrireExpediteurSms({ ...e, mode });
  revalidatePath('/studio/sms');
  return { ok: 'Saved.' };
}

// ── Les heures permises ─────────────────────────────────────────────────────────────────────────────────────
function lireRegle(f: FormData): RegleHeures | null {
  const r: RegleHeures = { jours: [...new Set(f.getAll('jour').map(Number))].sort(), debut: lire(f, 'debut').slice(0, 5), fin: lire(f, 'fin').slice(0, 5) };
  if (f.get('feries') === 'on') r.feries = true;
  return regleValide(r) ? r : null;
}
const INVALIDE = 'Choose at least one day, and an end time after the start time.';

export async function enregistrerHeures(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const r = lireRegle(f), pays = lire(f, 'pays');
  if (!r) return { erreur: INVALIDE };
  const h = await lireHeures();
  if (pays === 'general') await ecrireHeures({ ...h, generale: { jours: r.jours, debut: r.debut, fin: r.fin } });
  else {
    if (!PAYS.includes(pays)) return { erreur: 'Choose a country.' };
    if (!PAYS_FERIES.includes(pays)) delete r.feries;
    await ecrireHeures({ ...h, pays: { ...h.pays, [pays]: r } });
  }
  revalidatePath('/studio/sms');
  return { ok: 'Saved.' };
}
export async function supprimerHeures(f: FormData): Promise<void> {
  await exigerAdmin();
  const h = await lireHeures(), pays = { ...h.pays };
  delete pays[lire(f, 'pays')];
  await ecrireHeures({ ...h, pays });
  revalidatePath('/studio/sms');
}
