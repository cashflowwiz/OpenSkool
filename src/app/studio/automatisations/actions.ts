'use server';
// Les actions du module Automatisations et de ses webhooks. Chacune commence par exigerAdmin() et relit tout ce que le
// navigateur envoie. Les changements qui comptent s'inscrivent au journal (audit_log).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, one } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { chercherContacts, contactParId, nomComplet, tagParNom, type Tag } from '@/lib/studio/contacts';
import { estUuid } from '@/lib/studio/automatisations/modele';
import type { Probleme } from '@/lib/studio/automatisations/problemes';
import {
  activer, choix, creerAutomatisation, dupliquerAutomatisation, enregistrerFil, eteindre, lireAutomatisation, parcours, regler, supprimerAutomatisation,
  type Enregistrement, type EtapeParcourue,
} from '@/lib/studio/automatisations/donnees';
import { arreterTous, essayer, sortir } from '@/lib/studio/automatisations/moteur';
import { allumerWebhook, changerSecret, creerWebhook, essayerWebhook, modifierWebhook, supprimerWebhook } from '@/lib/studio/webhooks/webhooks';

const PAGE = '/studio/automatisations';
export interface EtatAuto { ok?: string; erreur?: string }
export interface EtatSecret extends EtatAuto { secret?: string }

const id = (f: FormData, k = 'id') => { const v = f.get(k); return estUuid(v) ? v : null; };
const ligne = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const journal = (acteur: string, action: string, cible: string | null) => q(`insert into audit_log (actor_id, action, target) values ($1, $2, $3)`, [acteur, action, cible]);

// ── Automatisations ─────────────────────────────────────────────────────────────────────────────────────────
export async function creer(_: EtatAuto, f: FormData): Promise<EtatAuto> {
  const a = await exigerAdmin();
  const nom = ligne(f.get('name'), 120);
  if (!nom) return { erreur: 'Give it a name.' };
  const nouveau = await creerAutomatisation(nom, ligne(f.get('template'), 40) || null);
  await journal(a.id, 'automatisation.creer', nouveau);
  redirect(`${PAGE}/${nouveau}`);
}

export async function basculer(_: EtatAuto, f: FormData): Promise<EtatAuto> {
  const u = await exigerAdmin();
  const a = id(f);
  if (!a) return { erreur: 'This automation no longer exists.' };
  if (f.get('active') === '1') {
    const r = await activer(a);
    if (r.erreur) return { erreur: r.erreur };
    await journal(u.id, 'automatisation.activer', a);
  } else {
    await eteindre(a);
    await journal(u.id, 'automatisation.eteindre', a);
  }
  revalidatePath(PAGE, 'layout');
  return {};
}

// Les deux suivantes sont appelées par l'éditeur, sans formulaire.
export async function enregistrer(automatisation: string, version: number, fil: { triggers: unknown; steps: unknown }): Promise<Enregistrement> {
  const u = await exigerAdmin();
  if (!estUuid(automatisation) || !fil || typeof fil !== 'object') return { erreur: 'This automation no longer exists.' };
  const r = await enregistrerFil(automatisation, version, { triggers: fil.triggers, steps: fil.steps });
  if ('version' in r) {
    await journal(u.id, 'automatisation.modifier', automatisation);
    revalidatePath(PAGE, 'layout');
  }
  return r;
}

export async function allumer(automatisation: string, active: boolean): Promise<{ erreur?: string; problemes?: Probleme[] }> {
  const u = await exigerAdmin();
  if (!estUuid(automatisation)) return { erreur: 'This automation no longer exists.' };
  if (active === true) {
    const r = await activer(automatisation);
    if (r.erreur) return r;
  } else await eteindre(automatisation);
  await journal(u.id, active === true ? 'automatisation.activer' : 'automatisation.eteindre', automatisation);
  revalidatePath(PAGE, 'layout');
  return {};
}

export async function creerTag(nom: string): Promise<{ tag: Tag } | { erreur: string }> {
  await exigerAdmin();
  const n = ligne(nom, 60);
  if (!n) return { erreur: 'Give the tag a name.' };
  const t = await tagParNom(n);
  return { tag: { id: t.id, name: t.name } };
}

export async function chercherPersonnes(texte: string): Promise<{ id: string; nom: string; email: string | null }[]> {
  await exigerAdmin();
  const t = ligne(texte, 100);
  const { lignes } = await chercherContacts({ texte: t, limite: 8 });
  return lignes.map((c) => ({ id: c.id, nom: nomComplet(c), email: c.email }));
}

export async function essayerSur(automatisation: string, contact: string): Promise<{ erreur: string } | { nom: string; etapes: EtapeParcourue[]; fini: boolean }> {
  const u = await exigerAdmin();
  const a = estUuid(automatisation) ? await lireAutomatisation(automatisation) : null;
  const c = estUuid(contact) ? await contactParId(contact) : null;
  if (!a) return { erreur: 'This automation no longer exists.' };
  if (!c) return { erreur: 'Choose a contact.' };
  if (!a.steps.length) return { erreur: 'Add a step first.' };
  await journal(u.id, 'automatisation.essayer', `${automatisation} ${c.id}`);
  const passage = await essayer(automatisation, c);
  const p = passage ? await parcours(a, passage, await choix()) : null;
  if (!p) return { erreur: 'The test could not start. Try again.' };
  return { nom: p.nom, etapes: p.etapes, fini: p.status !== 'running' };
}

export async function sortirPersonne(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const p = id(f);
  if (p && await sortir(p)) await journal(u.id, 'automatisation.sortir', p);
  revalidatePath(PAGE, 'layout');
}

export async function arreterToutLeMonde(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const a = id(f);
  if (!a) return;
  const n = await arreterTous(a);
  await journal(u.id, 'automatisation.arreter', `${a} ${n}`);
  revalidatePath(PAGE, 'layout');
}

export async function enregistrerReglages(_: EtatAuto, f: FormData): Promise<EtatAuto> {
  const u = await exigerAdmin();
  const a = id(f);
  const nom = ligne(f.get('name'), 120);
  if (!a) return { erreur: 'This automation no longer exists.' };
  if (!nom) return { erreur: 'Give it a name.' };
  await regler(a, nom, f.get('reentry') === 'on');
  await journal(u.id, 'automatisation.regler', a);
  revalidatePath(PAGE, 'layout');
  return { ok: 'Saved.' };
}

export async function dupliquer(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const a = id(f);
  const copie = a ? await dupliquerAutomatisation(a) : null;
  if (!copie) redirect(PAGE);
  await journal(u.id, 'automatisation.dupliquer', copie);
  redirect(`${PAGE}/${copie}`);
}

export async function supprimer(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const a = id(f);
  if (a) { await supprimerAutomatisation(a); await journal(u.id, 'automatisation.supprimer', a); }
  redirect(PAGE);
}

// ── Webhooks ────────────────────────────────────────────────────────────────────────────────────────────────
export async function ajouterWebhook(_: EtatSecret, f: FormData): Promise<EtatSecret> {
  const u = await exigerAdmin();
  const r = await creerWebhook(f.get('url'), f.getAll('events'));
  if ('erreur' in r) return r;
  await journal(u.id, 'webhook.creer', r.id);
  revalidatePath(PAGE);
  // Le secret ne passe qu'ici : il n'est gardé que chiffré.
  return { secret: r.secret };
}

export async function enregistrerWebhook(_: EtatAuto, f: FormData): Promise<EtatAuto> {
  const u = await exigerAdmin();
  const w = id(f);
  if (!w) return { erreur: 'This webhook no longer exists.' };
  const r = await modifierWebhook(w, f.get('url'), f.getAll('events'));
  if (r.erreur) return { erreur: r.erreur };
  await journal(u.id, 'webhook.modifier', w);
  revalidatePath(PAGE);
  return { ok: 'Saved.' };
}

export async function renouvelerSecret(_: EtatSecret, f: FormData): Promise<EtatSecret> {
  const u = await exigerAdmin();
  const w = id(f);
  const secret = w ? await changerSecret(w) : null;
  if (!secret) return { erreur: 'This webhook no longer exists.' };
  await journal(u.id, 'webhook.secret', w);
  return { secret };
}

export async function testerWebhook(_: EtatAuto, f: FormData): Promise<EtatAuto> {
  await exigerAdmin();
  const w = id(f);
  if (!w) return { erreur: 'This webhook no longer exists.' };
  const r = await essayerWebhook(w);
  revalidatePath(PAGE);
  return r;
}

export async function basculerWebhook(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const w = id(f);
  if (!w || !(await one(`select 1 from webhooks where id = $1`, [w]))) return;
  await allumerWebhook(w, f.get('active') === '1');
  await journal(u.id, f.get('active') === '1' ? 'webhook.activer' : 'webhook.eteindre', w);
  revalidatePath(PAGE);
}

export async function retirerWebhook(f: FormData): Promise<void> {
  const u = await exigerAdmin();
  const w = id(f);
  if (w) { await supprimerWebhook(w); await journal(u.id, 'webhook.supprimer', w); }
  revalidatePath(PAGE);
}
