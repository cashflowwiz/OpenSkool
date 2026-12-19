// Le visiteur d'une page de tunnel : un identifiant tiré au hasard (les visiteurs uniques), sa provenance au premier
// passage (utm_*, site d'avant), et le contact reconnu après une inscription ou un achat.
//
// Un cookie ne peut être posé que par une action ou une route : c'est /f/vue, appelée par la page à son affichage, qui
// pose l'identifiant et la provenance.
import 'server-only';
import { cookies } from 'next/headers';
import { createHmac } from 'node:crypto';
import { q, one } from '../../db';
import { EN_PROD } from '../../config';
import { egaux, jeton } from '../../securite';
import { contactParId, contactParJeton, provenance, type Contact, type Provenance } from '../contacts';
import { estUuid, type Variables } from './pages';

export const COOKIE_VISITEUR = 'os_visiteur';
export const COOKIE_PROVENANCE = 'os_provenance';
export const COOKIE_CONTACT = 'os_contact';
const JOUR = 86400;
const OPTIONS = { httpOnly: true, secure: EN_PROD, sameSite: 'lax' as const, path: '/' };

const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|headless|lighthouse|monitor|uptime|scan|fetch|axios|go-http|java\//i;
export const estRobot = (ua: string | null | undefined): boolean => !ua || ROBOT.test(ua);

// ── Le visiteur ─────────────────────────────────────────────────────────────────────────────────────────────
export async function visiteurCourant(): Promise<string | null> {
  const v = (await cookies()).get(COOKIE_VISITEUR)?.value;
  return v && /^[A-Za-z0-9_-]{16,40}$/.test(v) ? v : null;
}
/** À appeler depuis une action ou une route : rend l'identifiant du visiteur, posé s'il n'en avait pas. */
export async function assurerVisiteur(): Promise<string> {
  const v = (await visiteurCourant()) ?? jeton(16);
  (await cookies()).set(COOKIE_VISITEUR, v, { ...OPTIONS, maxAge: 400 * JOUR });
  return v;
}

// ── La provenance ───────────────────────────────────────────────────────────────────────────────────────────
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

/** La provenance d'un passage : les utm_* de l'adresse, la page d'arrivée, et le site d'avant s'il est extérieur. */
export function lireProvenance(adresse: string, referent: string, hote: string): Provenance {
  const u = (() => { try { return new URL(adresse, 'https://example.com'); } catch { return new URL('https://example.com/'); } })();
  let avant: string | null = null;
  try {
    const r = new URL(referent);
    if (/^https?:$/.test(r.protocol) && r.host !== hote) avant = r.origin + r.pathname;
  } catch { /* pas de référent */ }
  // Sans adresse connue, la page d'arrivée reste vide : « / » n'a pas été mesuré.
  return provenance(u.searchParams, avant, adresse ? u.pathname : null);
}

/** La provenance gardée jusqu'à l'inscription. `inscrit` : elle a servi, un nouveau passage marqué la remplacera. */
export async function provenanceCourante(): Promise<{ p: Provenance; inscrit: boolean } | null> {
  const v = (await cookies()).get(COOKIE_PROVENANCE)?.value;
  if (!v || v.length > 3000) return null;
  try {
    const o = JSON.parse(v) as Record<string, unknown>;
    const p: Provenance = { at: typeof o.at === 'string' && Number.isFinite(Date.parse(o.at)) ? o.at : new Date().toISOString() };
    for (const k of [...UTM, 'referrer', 'landing'] as const) if (typeof o[k] === 'string') p[k] = (o[k] as string).slice(0, 300);
    return { p, inscrit: o.inscrit === true };
  } catch {
    return null;
  }
}
export async function poserProvenance(p: Provenance, inscrit = false): Promise<void> {
  (await cookies()).set(COOKIE_PROVENANCE, JSON.stringify(inscrit ? { ...p, inscrit } : p), { ...OPTIONS, maxAge: 90 * JOUR });
}
/** Garde le premier passage ; après une inscription, le prochain passage qui porte une campagne ou un site d'avant. */
export async function noterProvenance(nouvelle: Provenance): Promise<void> {
  const avant = await provenanceCourante();
  if (avant && !(avant.inscrit && (nouvelle.referrer || UTM.some((k) => nouvelle[k])))) return;
  await poserProvenance(nouvelle);
}

// ── Le contact reconnu ──────────────────────────────────────────────────────────────────────────────────────
// Le cookie porte le jeton du contact. Mais taper l'e-mail d'un autre dans un formulaire ne prouve rien : si le contact
// existait déjà, le cookie ne porte que ce que ce visiteur vient d'écrire, signé par le jeton du contact (qui, lui, ne
// sort pas). Le contact est alors reconnu, sans que son nom, son téléphone ou ses champs connus s'affichent dans la page
// ou dans le bon de commande d'un inconnu.
export interface Saisie { first_name?: string | null; last_name?: string | null; phone?: string | null }

const signer = (c: Contact, corps: string) => createHmac('sha256', c.token).update(`${c.id}.${corps}`).digest('base64url');

export function valeurCookieContact(c: Contact, saisie: Saisie | null): string {
  if (!saisie) return c.token;
  const corps = Buffer.from(JSON.stringify([saisie.first_name ?? null, saisie.last_name ?? null, saisie.phone ?? null])).toString('base64url');
  return `p.${c.id}.${corps}.${signer(c, corps)}`;
}

export async function lireCookieContact(v: string | undefined): Promise<{ contact: Contact; complet: boolean } | null> {
  if (!v || v.length > 1500) return null;
  if (!v.startsWith('p.')) {
    const contact = await contactParJeton(v);
    return contact ? { contact, complet: true } : null;
  }
  const [, id, corps, signature] = v.split('.');
  const c = estUuid(id) ? await contactParId(id) : null;
  if (!c || !corps || !signature || !egaux(signature, signer(c, corps))) return null;
  try {
    const [prenom, nom, tel] = JSON.parse(Buffer.from(corps, 'base64url').toString('utf8')) as (string | null)[];
    return { contact: { ...c, first_name: prenom, last_name: nom, phone: tel, fields: {} }, complet: false };
  } catch {
    return null;
  }
}

/** Le contact reconnu sur ce navigateur, ou null. Son nom et son téléphone sont ceux qu'il a lui-même donnés ici. */
export async function contactCourant(): Promise<Contact | null> {
  return (await lireCookieContact((await cookies()).get(COOKIE_CONTACT)?.value))?.contact ?? null;
}

/**
 * Reconnaît le contact sur ce navigateur (depuis une action ou une route). `saisie` : ce que le visiteur vient d'écrire,
 * quand le contact existait déjà ; sans elle, le contact est reconnu en entier (créé à l'instant par ce visiteur).
 */
export async function reconnaitreContact(c: Contact, saisie: Saisie | null = null): Promise<void> {
  const jar = await cookies();
  const avant = await lireCookieContact(jar.get(COOKIE_CONTACT)?.value);
  // Déjà reconnu en entier sur ce navigateur : il le reste.
  const entier = avant?.complet && avant.contact.id === c.id;
  jar.set(COOKIE_CONTACT, valeurCookieContact(c, entier ? null : saisie), { ...OPTIONS, maxAge: 400 * JOUR });
  const v = await visiteurCourant();
  // Ses visites d'avant l'inscription lui reviennent.
  if (v) await q(`update page_views set contact_id = $2 where visitor = $1 and contact_id is null`, [v, c.id]);
}

/** Ce que les textes d'une page peuvent reprendre : {{first_name|there}}, {{email}}, et les champs personnalisés. */
export function variablesDe(c: Contact | null): Variables {
  if (!c) return {};
  const v: Variables = {};
  for (const [k, x] of Object.entries(c.fields ?? {})) if (typeof x === 'string' || typeof x === 'number') v[k] = String(x);
  return { ...v, first_name: c.first_name ?? '', last_name: c.last_name ?? '', email: c.email ?? '', phone: c.phone ?? '' };
}

// ── L'offre à durée limitée, par visiteur ───────────────────────────────────────────────────────────────────
/** La date du premier passage de ce visiteur (ou de ce contact, sur un autre appareil) dans le tunnel ; null s'il arrive. */
export async function premierPassage(tunnelId: string, visiteur: string | null, contactId: string | null): Promise<Date | null> {
  if (!visiteur && !contactId) return null;
  const r = await one<{ at: string | null }>(
    `select min(v.at) as at from page_views v join funnel_steps s on s.id = v.step_id
     where s.funnel_id = $1 and (v.visitor = $2 or v.contact_id = $3::uuid)`, [tunnelId, visiteur ?? '', contactId]);
  return r?.at ? new Date(r.at) : null;
}

// Les étapes que la fin de l'offre ferme. Les remerciements et les offres d'après l'achat restent ouverts à ceux qui ont
// acheté à temps, l'inscription aussi.
const FERMEES = new Set(['sales', 'checkout', 'page']);

/** Le délai est passé pour ce visiteur, et cette étape est de celles qu'il ferme. */
export function delaiPasse(e: { id: string; kind: string }, delai: { days: number; redirect_step: string } | null | undefined, debut: Date | null, maintenant = Date.now()): boolean {
  return !!delai && !!debut && e.id !== delai.redirect_step && FERMEES.has(e.kind) && maintenant >= debut.getTime() + delai.days * JOUR * 1000;
}
