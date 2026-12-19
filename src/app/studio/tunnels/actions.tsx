'use server';
// Les actions de l'écran Funnels. Chacune commence par exigerAdmin() et ne croit rien de ce qu'elle reçoit : les
// vérifications vivent dans src/lib/studio/tunnels.
import type { ReactNode } from 'react';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { exigerAdmin } from '@/lib/auth';
import { tagParNom } from '@/lib/studio/contacts';
import { estBut, estGenre } from '@/lib/studio/tunnels/modeles';
import { estUuid, type Page } from '@/lib/studio/tunnels/pages';
import {
  archiverTunnel, creerEtape, creerTunnel, deplacerEtape, dupliquerTunnel, enregistrerBrouillon, enregistrerImage, enregistrerPage, enregistrerPrix,
  jeterBrouillon, lireEtape, lireVersion, majEtape, majReglages, majTunnel, publierEtape, supprimerEtape, versions, type PageEnregistree, type ReglagesEtape, type Retour, type Version,
} from '@/lib/studio/tunnels/etapes';
import BonDeCommande from '@/components/studio/ventes/BonDeCommande';
import BoutonsOffre from '@/components/studio/ventes/BoutonsOffre';

export interface Etat { ok?: string; erreur?: string }
const txt = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);
const id = (f: FormData, k = 'id') => { const v = f.get(k); return estUuid(v) ? v : null; };
const journal = (acteur: string, action: string, cible: string) => q(`insert into audit_log (actor_id, action, target) values ($1, $2, $3)`, [acteur, action, cible]);
const rendre = (r: Retour): Etat => (r.ok ? { ok: 'Saved.' } : { erreur: r.erreur });

// ── Tunnels ─────────────────────────────────────────────────────────────────────────────────────────────────
export async function nouveauTunnel(_: Etat, f: FormData): Promise<Etat> {
  const a = await exigerAdmin();
  const nom = txt(f, 'name', 120), but = f.get('goal');
  if (!nom) return { erreur: 'Give your funnel a name.' };
  if (!estBut(but)) return { erreur: 'Choose what this funnel is for.' };
  const t = await creerTunnel(nom, but);
  await journal(a.id, 'tunnel.creer', t);
  redirect(`/studio/tunnels/${t}`);
}

export async function copierTunnel(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const t = id(f) ? await dupliquerTunnel(id(f)!) : null;
  if (!t) return;
  await journal(a.id, 'tunnel.dupliquer', t);
  redirect(`/studio/tunnels/${t}?onglet=settings`);
}

export async function classerTunnel(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  const t = id(f);
  if (!t) return;
  const archiver = f.get('archiver') === '1';
  await archiverTunnel(t, archiver);
  await journal(a.id, archiver ? 'tunnel.archiver' : 'tunnel.reprendre', t);
  revalidatePath('/studio/tunnels', 'layout');
}

export async function reglerTunnel(_: Etat, f: FormData): Promise<Etat> {
  const a = await exigerAdmin();
  const t = id(f);
  if (!t) return { erreur: 'This funnel no longer exists.' };
  const r = await majTunnel(t, {
    name: txt(f, 'name', 120), slug: txt(f, 'slug', 80),
    deadline: f.get('deadline') === 'on' ? { days: Number(txt(f, 'days', 5)), redirect_step: txt(f, 'redirect_step', 40) } : null,
  });
  if (r.ok) { await journal(a.id, 'tunnel.regler', t); revalidatePath('/studio/tunnels', 'layout'); }
  return rendre(r);
}

// ── Étapes ──────────────────────────────────────────────────────────────────────────────────────────────────
export async function nouvelleEtape(_: Etat, f: FormData): Promise<Etat> {
  const a = await exigerAdmin();
  const t = id(f), genre = f.get('kind');
  if (!t || !estGenre(genre)) return { erreur: 'Choose a kind of step.' };
  const e = await creerEtape(t, genre, txt(f, 'name', 120));
  if (!e) return { erreur: 'This funnel no longer exists.' };
  await journal(a.id, 'tunnel.etape.creer', e);
  revalidatePath(`/studio/tunnels/${t}`);
  return { ok: 'Step added.' };
}

const rafraichir = (f: FormData) => { const t = id(f, 'tunnel'); if (t) revalidatePath(`/studio/tunnels/${t}`, 'layout'); };

export async function bougerEtape(f: FormData): Promise<void> {
  await exigerAdmin();
  if (id(f)) await deplacerEtape(id(f)!, f.get('sens') === 'haut' ? -1 : 1);
  rafraichir(f);
}
export async function retirerEtape(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  if (id(f)) { await supprimerEtape(id(f)!); await journal(a.id, 'tunnel.etape.supprimer', id(f)!); }
  rafraichir(f);
}
export async function mettreEnLigne(f: FormData): Promise<void> {
  const a = await exigerAdmin();
  if (id(f)) { await publierEtape(id(f)!, f.get('publier') === '1'); await journal(a.id, f.get('publier') === '1' ? 'tunnel.etape.publier' : 'tunnel.etape.depublier', id(f)!); }
  rafraichir(f);
}

export async function reglerEtape(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const e = id(f);
  if (!e) return { erreur: 'This step no longer exists.' };
  const r = await majEtape(e, txt(f, 'name', 120), txt(f, 'slug', 80));
  if (r.ok) rafraichir(f);
  return rendre(r);
}

async function regler(f: FormData, r: ReglagesEtape): Promise<Etat> {
  const e = id(f);
  if (!e) return { erreur: 'This step no longer exists.' };
  const s = await majReglages(e, r);
  if (s.ok) rafraichir(f);
  return rendre(s);
}

export async function reglerReferencement(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  return regler(f, { seo_title: txt(f, 'seo_title', 120), seo_description: txt(f, 'seo_description', 300), indexable: f.get('indexable') === 'on' });
}

export async function reglerInscription(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  // Les nouveaux tags ne se créent que si le reste est juste : un formulaire refusé ne laisse rien derrière lui.
  const base: ReglagesEtape = {
    after_optin: txt(f, 'after_optin', 10) as ReglagesEtape['after_optin'], redirect_url: txt(f, 'redirect_url', 1000), message: txt(f, 'message', 1000),
    double_optin: f.get('double_optin') === 'on', sequence: txt(f, 'sequence', 40) || null,
  };
  const r = await regler(f, base);
  if (r.erreur) return r;
  const choisis = f.getAll('tags').filter(estUuid);
  const neufs = [...new Set(txt(f, 'new_tags', 600).split(',').map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 20);
  for (const n of neufs) choisis.push((await tagParNom(n)).id);
  return regler(f, { tags: choisis });
}

export async function reglerOffre(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const e = id(f), prix = txt(f, 'price', 40);
  if (!e) return { erreur: 'This step no longer exists.' };
  const r = await regler(f, { yes_step: txt(f, 'yes_step', 40) || null, no_step: txt(f, 'no_step', 40) || null });
  if (r.erreur) return r;
  const p = await enregistrerPrix(e, { main: prix ? [prix] : [], bumps: [] });
  rafraichir(f);
  return rendre(p);
}

export async function reglerPrix(_: Etat, f: FormData): Promise<Etat> {
  await exigerAdmin();
  const e = id(f);
  if (!e) return { erreur: 'This step no longer exists.' };
  const bumps = f.getAll('bump').map(String), titres = f.getAll('bump_headline').map(String), textes = f.getAll('bump_description').map(String);
  const r = await enregistrerPrix(e, { main: f.getAll('main').map(String), bumps: bumps.map((price_id, i) => ({ price_id, headline: titres[i] ?? '', description: textes[i] ?? '' })) });
  if (r.ok) rafraichir(f);
  return rendre(r);
}

// ── Éditeur de page ─────────────────────────────────────────────────────────────────────────────────────────
/** `a` : l'heure du serveur, pour que l'éditeur sache laquelle de deux versions est la plus récente. */
export async function sauverPage(etape: string, page: unknown): Promise<PageEnregistree & { a: number }> {
  const a = await exigerAdmin();
  const r = await enregistrerPage(etape, page, a.id);
  if (r.ok) await journal(a.id, 'tunnel.page.enregistrer', etape);
  return { ...r, a: Date.now() };
}
export async function sauverBrouillon(etape: string, page: unknown): Promise<string | null> {
  await exigerAdmin();
  return enregistrerBrouillon(etape, page);
}
export async function abandonnerBrouillon(etape: string): Promise<number> {
  await exigerAdmin();
  await jeterBrouillon(etape);
  return Date.now();
}
export async function listerVersions(etape: string): Promise<Version[]> {
  await exigerAdmin();
  return estUuid(etape) ? versions(etape) : [];
}
export async function ouvrirVersion(etape: string, version: number): Promise<Page | null> {
  await exigerAdmin();
  return lireVersion(etape, version);
}
export async function deposerImage(f: FormData): Promise<{ url: string } | { erreur: string }> {
  await exigerAdmin();
  return enregistrerImage(f);
}
/** L'aperçu du bon de commande ou des boutons d'offre avec les textes en cours d'écriture. */
export async function apercuVente(etape: string, textes: string[]): Promise<ReactNode> {
  await exigerAdmin();
  const e = await lireEtape(etape);
  const [a, b] = Array.isArray(textes) ? textes.map((x) => String(x).slice(0, 120) || undefined) : [];
  if (e?.kind === 'checkout') return <BonDeCommande etapeId={e.id} bouton={a} apercu />;
  if (e?.kind === 'upsell' || e?.kind === 'downsell') return <BoutonsOffre etapeId={e.id} oui={a} non={b} apercu />;
  return null;
}
