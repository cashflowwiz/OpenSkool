// Les tunnels et leurs étapes en base : création depuis un modèle, copie, ordre, réglages, pages et leurs versions,
// prix vendus par une étape. Les actions de l'écran (src/app/studio/tunnels/actions.ts) n'appellent que ces fonctions.
import 'server-only';
import { q, one, tx } from '../../db';
import { slugifier } from '../../format';
import { lireChampImage } from '../../images';
import { montant, rythme } from '../argent';
import { adresseSure, estUuid, lirePage, pagePourRendu, tousLesBlocs, verifierPage, type Bloc, type Page } from './pages';
import { ETAPES_PAR_BUT, NOMS_GENRE, pageModele, type But, type Genre, type Modele } from './modeles';

// ── Types ───────────────────────────────────────────────────────────────────────────────────────────────────
export interface ReglagesTunnel { deadline?: { days: number; redirect_step: string } | null }
export interface ReglagesEtape {
  seo_title?: string; seo_description?: string; indexable?: boolean;
  after_optin?: 'next' | 'url' | 'message'; redirect_url?: string; message?: string;
  double_optin?: boolean; tags?: string[]; sequence?: string | null;
  yes_step?: string | null; no_step?: string | null;
}
export interface Tunnel { id: string; name: string; slug: string; goal: But; settings: ReglagesTunnel; archived_at: string | null; created_at: string }
export interface Etape { id: string; funnel_id: string; kind: Genre; name: string; slug: string; position: number; settings: ReglagesEtape; published: boolean; updated_at: string; draft_at: string | null }
export interface EtapeComplete extends Etape { page: Page; draft: Page | null }

const COL_TUNNEL = `id, name, slug, goal, settings, archived_at, created_at`;
const COL_ETAPE = `id, funnel_id, kind, name, slug, position, settings, published, updated_at, draft_at`;
export type Retour = { ok: true } | { ok: false; erreur: string };
const refus = (erreur: string): { ok: false; erreur: string } => ({ ok: false, erreur });

// ── Lecture ─────────────────────────────────────────────────────────────────────────────────────────────────
export const lireTunnel = async (id: string): Promise<Tunnel | null> => (estUuid(id) ? one<Tunnel>(`select ${COL_TUNNEL} from funnels where id = $1`, [id]) : null);
export const lireEtapes = async (tunnelId: string): Promise<Etape[]> =>
  (estUuid(tunnelId) ? q<Etape>(`select ${COL_ETAPE} from funnel_steps where funnel_id = $1 order by position, created_at, id`, [tunnelId]) : []);
export async function lireEtape(id: string): Promise<EtapeComplete | null> {
  if (!estUuid(id)) return null;
  const e = await one<Etape & { page: unknown; draft: unknown }>(`select ${COL_ETAPE}, page, draft from funnel_steps where id = $1`, [id]);
  return e ? { ...e, page: pagePourRendu(e.page), draft: e.draft ? lirePage(e.draft, { brouillon: true }).page : null } : null;
}

// ── Adresses ────────────────────────────────────────────────────────────────────────────────────────────────
// Les mots pris par les routes de src/app/f.
const RESERVES = new Set(['media', 'vue']);
export const estSlug = (s: string): boolean => /^[a-z0-9-]{1,60}$/.test(s) && !RESERVES.has(s);

export async function slugTunnelLibre(base: string, sauf?: string): Promise<string> {
  for (let n = 1; n < 200; n++) {
    const s = n === 1 ? base : `${base.slice(0, 55)}-${n}`;
    if (estSlug(s) && !(await one(`select 1 from funnels where slug = $1 and id is distinct from $2::uuid`, [s, sauf ?? null]))) return s;
  }
  return `${base.slice(0, 48)}-${Date.now().toString(36)}`;
}
async function slugEtapeLibre(tunnelId: string, base: string, sauf?: string): Promise<string> {
  for (let n = 1; n < 200; n++) {
    const s = n === 1 ? base : `${base.slice(0, 55)}-${n}`;
    if (!(await one(`select 1 from funnel_steps where funnel_id = $1 and slug = $2 and id is distinct from $3::uuid`, [tunnelId, s, sauf ?? null]))) return s;
  }
  return `${base.slice(0, 48)}-${Date.now().toString(36)}`;
}

// ── Tunnels ─────────────────────────────────────────────────────────────────────────────────────────────────
export async function creerTunnel(nom: string, but: But): Promise<string> {
  const slug = await slugTunnelLibre(slugifier(nom));
  return tx(async (t) => {
    const [f] = await t<{ id: string }>(`insert into funnels (name, slug, goal) values ($1, $2, $3) returning id`, [nom, slug, but]);
    for (const [i, e] of ETAPES_PAR_BUT[but].entries()) {
      const page = JSON.stringify(pageModele(e.modele, nom));
      const [s] = await t<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position, page) values ($1,$2,$3,$4,$5,$6::jsonb) returning id`,
        [f.id, e.kind, e.name, e.slug, i, page]);
      await t(`insert into page_revisions (step_id, page) values ($1, $2::jsonb)`, [s.id, page]);
    }
    return f.id;
  });
}

// Remplace, dans une page ou des réglages, les étapes de l'original par celles de la copie.
function relier<T>(v: T, ids: Map<string, string>): T {
  let s = JSON.stringify(v);
  for (const [avant, apres] of ids) s = s.replaceAll(avant, apres);
  return JSON.parse(s) as T;
}

export async function dupliquerTunnel(id: string): Promise<string | null> {
  const f = await lireTunnel(id);
  if (!f) return null;
  const nom = `${f.name.slice(0, 113)} (copy)`;
  const slug = await slugTunnelLibre(slugifier(`${f.slug}-copy`));
  return tx(async (t) => {
    const [copie] = await t<{ id: string }>(`insert into funnels (name, slug, goal) values ($1, $2, $3) returning id`, [nom, slug, f.goal]);
    const etapes = await t<{ id: string; kind: string; name: string; slug: string; position: number; page: unknown; settings: unknown; published: boolean }>(
      `select id, kind, name, slug, position, page, settings, published from funnel_steps where funnel_id = $1 order by position, created_at, id`, [id]);
    const ids = new Map<string, string>();
    for (const e of etapes) {
      const [n] = await t<{ id: string }>(`insert into funnel_steps (funnel_id, kind, name, slug, position, published) values ($1,$2,$3,$4,$5,$6) returning id`,
        [copie.id, e.kind, e.name, e.slug, e.position, e.published]);
      ids.set(e.id, n.id);
    }
    for (const e of etapes) {
      const page = JSON.stringify(relier(e.page, ids));
      await t(`update funnel_steps set page = $2::jsonb, settings = $3::jsonb where id = $1`, [ids.get(e.id), page, JSON.stringify(relier(e.settings, ids))]);
      await t(`insert into page_revisions (step_id, page) values ($1, $2::jsonb)`, [ids.get(e.id), page]);
      await t(`insert into step_prices (step_id, price_id, role, position, headline, description)
               select $2, price_id, role, position, headline, description from step_prices where step_id = $1`, [e.id, ids.get(e.id)]);
    }
    await t(`update funnels set settings = $2::jsonb where id = $1`, [copie.id, JSON.stringify(relier(f.settings ?? {}, ids))]);
    return copie.id;
  });
}

export interface EntreeTunnel { name: string; slug: string; deadline: { days: number; redirect_step: string } | null }
export async function majTunnel(id: string, e: EntreeTunnel): Promise<Retour> {
  const name = e.name.trim().slice(0, 120);
  if (!name) return refus('Give your funnel a name.');
  const slug = slugifier(e.slug.trim() || name);
  if (!estSlug(slug)) return refus('This address is reserved. Choose another one.');
  if (await one(`select 1 from funnels where slug = $1 and id <> $2`, [slug, id])) return refus('This address is already used by another funnel.');
  if (e.deadline) {
    if (!Number.isInteger(e.deadline.days) || e.deadline.days < 1 || e.deadline.days > 365) return refus('The offer can last from 1 to 365 days.');
    if (!estUuid(e.deadline.redirect_step) || !(await one(`select 1 from funnel_steps where id = $1 and funnel_id = $2`, [e.deadline.redirect_step, id]))) return refus('Choose the step to open once the time is up.');
  }
  await q(`update funnels set name = $2, slug = $3, settings = settings || $4::jsonb where id = $1`, [id, name, slug, JSON.stringify({ deadline: e.deadline })]);
  return { ok: true };
}

export async function archiverTunnel(id: string, archiver: boolean): Promise<void> {
  await q(`update funnels set archived_at = ${archiver ? 'now()' : 'null'} where id = $1`, [id]);
}

// ── Étapes ──────────────────────────────────────────────────────────────────────────────────────────────────
export async function creerEtape(tunnelId: string, kind: Genre, nom: string): Promise<string | null> {
  const f = await lireTunnel(tunnelId);
  if (!f) return null;
  const name = nom.trim().slice(0, 120) || NOMS_GENRE[kind];
  const page = JSON.stringify(pageModele(kind as Modele, kind === 'page' ? name : f.name));
  const slug = await slugEtapeLibre(tunnelId, slugifier(name));
  return tx(async (t) => {
    const [s] = await t<{ id: string }>(
      `insert into funnel_steps (funnel_id, kind, name, slug, position, page)
       values ($1,$2,$3,$4,(select coalesce(max(position), -1) + 1 from funnel_steps where funnel_id = $1),$5::jsonb) returning id`, [tunnelId, kind, name, slug, page]);
    await t(`insert into page_revisions (step_id, page) values ($1, $2::jsonb)`, [s.id, page]);
    return s.id;
  });
}

export async function deplacerEtape(id: string, sens: -1 | 1): Promise<void> {
  if (!estUuid(id)) return;
  await tx(async (t) => {
    const ordre = await t<{ id: string }>(
      `select id from funnel_steps where funnel_id = (select funnel_id from funnel_steps where id = $1) order by position, created_at, id for update`, [id]);
    const i = ordre.findIndex((r) => r.id === id), j = i + sens;
    if (i < 0 || j < 0 || j >= ordre.length) return;
    [ordre[i], ordre[j]] = [ordre[j], ordre[i]];
    for (const [k, r] of ordre.entries()) await t(`update funnel_steps set position = $2 where id = $1`, [r.id, k]);
  });
}

export const supprimerEtape = async (id: string): Promise<void> => { if (estUuid(id)) await q(`delete from funnel_steps where id = $1`, [id]); };
export const publierEtape = async (id: string, publier: boolean): Promise<void> => { if (estUuid(id)) await q(`update funnel_steps set published = $2, updated_at = now() where id = $1`, [id, publier]); };

export async function majEtape(id: string, nom: string, adresse: string): Promise<Retour> {
  const e = await lireEtape(id);
  if (!e) return refus('This step no longer exists.');
  const name = nom.trim().slice(0, 120);
  if (!name) return refus('Give this step a name.');
  const slug = slugifier(adresse.trim() || name);
  if (await one(`select 1 from funnel_steps where funnel_id = $1 and slug = $2 and id <> $3`, [e.funnel_id, slug, id])) return refus('This address is already used by another step.');
  await q(`update funnel_steps set name = $2, slug = $3, updated_at = now() where id = $1`, [id, name, slug]);
  return { ok: true };
}

/** Complète les réglages d'une étape, après les avoir vérifiés (une étape choisie doit venir plus loin dans le même tunnel). */
export async function majReglages(id: string, r: ReglagesEtape): Promise<Retour> {
  const e = await lireEtape(id);
  if (!e) return refus('This step no longer exists.');
  const s: ReglagesEtape = {};
  if (r.seo_title !== undefined) s.seo_title = r.seo_title.trim().slice(0, 120);
  if (r.seo_description !== undefined) s.seo_description = r.seo_description.trim().slice(0, 300);
  if (r.indexable !== undefined) s.indexable = r.indexable === true;
  if (r.after_optin !== undefined) {
    s.after_optin = ['next', 'url', 'message'].includes(r.after_optin) ? r.after_optin : 'next';
    s.redirect_url = '';
    if (s.after_optin === 'url') {
      const u = adresseSure(r.redirect_url);
      if (!u) return refus('The address must start with https://.');
      s.redirect_url = u;
    }
    s.message = (r.message ?? '').trim().slice(0, 1000);
    if (s.after_optin === 'message' && !s.message) return refus('Write the message to show.');
  }
  if (r.double_optin !== undefined) s.double_optin = r.double_optin === true;
  if (r.tags !== undefined) {
    const ids = [...new Set(r.tags.filter(estUuid))].slice(0, 50);
    s.tags = (await q<{ id: string }>(`select id from tags where id = any($1::uuid[])`, [ids])).map((t) => t.id);
  }
  if (r.sequence !== undefined) {
    const ok = r.sequence && estUuid(r.sequence) ? await one(`select 1 from sequences where id = $1 and archived_at is null`, [r.sequence]) : null;
    if (r.sequence && !ok) return refus('This sequence no longer exists.');
    s.sequence = r.sequence || null;
  }
  if (r.yes_step !== undefined || r.no_step !== undefined) {
    const etapes = await lireEtapes(e.funnel_id);
    const ici = etapes.findIndex((x) => x.id === id);
    for (const k of ['yes_step', 'no_step'] as const) {
      const v = r[k] || null;
      if (v && etapes.findIndex((x) => x.id === v) <= ici) return refus('Choose a step that comes after this one.');
      s[k] = v;
    }
  }
  await q(`update funnel_steps set settings = settings || $2::jsonb, updated_at = now() where id = $1`, [id, JSON.stringify(s)]);
  return { ok: true };
}

// ── Pages, brouillons, versions ─────────────────────────────────────────────────────────────────────────────
const VERSIONS_GARDEES = 100;

// Les étapes où mènent les boutons d'un bloc.
function etapesVisees(b: Bloc): string[] {
  if (b.type === 'button') return b.action === 'step' ? [b.step] : [];
  if (b.type === 'pricing') return b.plans.filter((p) => p.action === 'step').map((p) => p.step);
  if (b.type === 'countdown') return b.end === 'step' ? [b.step] : [];
  return [];
}

export type PageEnregistree = { ok: true; page: Page } | { ok: false; erreur: string; bloc: string | null };

/** « Save » : met la page en ligne, garde la version, efface le brouillon. */
export async function enregistrerPage(id: string, brut: unknown, par: string | null): Promise<PageEnregistree> {
  const e = await lireEtape(id);
  if (!e) return { ok: false, erreur: 'This step no longer exists.', bloc: null };
  const v = verifierPage(brut);
  if (!v.ok) return v;
  const ids = new Set((await lireEtapes(e.funnel_id)).map((x) => x.id));
  for (const b of tousLesBlocs(v.page.blocks)) {
    if (b.type === 'checkout' && e.kind !== 'checkout') return { ok: false, erreur: 'An order form only goes on a checkout step.', bloc: b.id };
    if (b.type === 'offer' && e.kind !== 'upsell' && e.kind !== 'downsell') return { ok: false, erreur: 'Offer buttons only go on an upsell or a downsell.', bloc: b.id };
    if (b.type === 'receipt' && e.kind !== 'thankyou') return { ok: false, erreur: 'An order summary only goes on a thank-you step.', bloc: b.id };
    if (etapesVisees(b).some((s) => !ids.has(s))) return { ok: false, erreur: 'This button leads to a step that no longer exists. Choose another one.', bloc: b.id };
  }
  const page = JSON.stringify(v.page);
  await tx(async (t) => {
    await t(`update funnel_steps set page = $2::jsonb, draft = null, draft_at = null, updated_at = now() where id = $1`, [id, page]);
    // Deux « Save » de suite sans changement ne font pas deux versions.
    await t(`insert into page_revisions (step_id, page, saved_by)
             select $1::uuid, $2::jsonb, $3::uuid where $2::jsonb is distinct from (select page from page_revisions where step_id = $1::uuid order by id desc limit 1)`, [id, page, par]);
    await t(`delete from page_revisions where step_id = $1 and id not in (select id from page_revisions where step_id = $1 order by id desc limit ${VERSIONS_GARDEES})`, [id]);
  });
  return { ok: true, page: v.page };
}

/** Le brouillon, gardé tout seul : mêmes bornes, mais une adresse incomplète ne bloque pas. Rend sa date. */
export async function enregistrerBrouillon(id: string, brut: unknown): Promise<string | null> {
  if (!estUuid(id)) return null;
  const { page, problemes } = lirePage(brut, { brouillon: true });
  if (problemes.some((p) => p.bloc === null && page.blocks.length === 0)) return null;
  // Revenu à la page en ligne (tout annulé) : il n'y a plus de brouillon.
  const r = await one<{ a: string }>(`update funnel_steps set draft = nullif($2::jsonb, page), draft_at = case when $2::jsonb = page then null else now() end where id = $1 returning now() as a`, [id, JSON.stringify(page)]);
  return r ? new Date(r.a).toISOString() : null;
}
export const jeterBrouillon = async (id: string): Promise<void> => { if (estUuid(id)) await q(`update funnel_steps set draft = null, draft_at = null where id = $1`, [id]); };

export interface Version { id: number; saved_at: string; par: string | null }
export async function versions(etapeId: string): Promise<Version[]> {
  const rows = await q<Version>(
    `select r.id, r.saved_at, coalesce(u.prenom, u.name, u.email) as par from page_revisions r left join users u on u.id = r.saved_by
     where r.step_id = $1 order by r.id desc limit 50`, [etapeId]);
  return rows.map((r) => ({ ...r, id: Number(r.id), saved_at: new Date(r.saved_at).toISOString() }));
}
export async function lireVersion(etapeId: string, versionId: number): Promise<Page | null> {
  if (!estUuid(etapeId) || !Number.isSafeInteger(versionId)) return null;
  const r = await one<{ page: unknown }>(`select page from page_revisions where id = $1 and step_id = $2`, [versionId, etapeId]);
  return r ? pagePourRendu(r.page) : null;
}

// ── Images des pages ────────────────────────────────────────────────────────────────────────────────────────
/** Garde une image déposée dans l'éditeur et rend son adresse publique. */
export async function enregistrerImage(f: FormData): Promise<{ url: string } | { erreur: string }> {
  const r = await lireChampImage(f, 'image');
  if ('erreur' in r) return r;
  const id = r.url?.match(/^\/api\/image\/([0-9a-f-]{36})$/i)?.[1];
  if (!id) return { erreur: 'This image can’t be read.' };
  return { url: (await montrerImage(id))! };
}
/** Rend publique une image déjà gardée, et donne son adresse ; null si elle n'existe plus. */
export async function montrerImage(id: string): Promise<string | null> {
  const i = await one<{ type: string }>(`select type from images where id = $1`, [id]);
  if (!i) return null;
  await q(`insert into funnel_images (image_id) values ($1) on conflict do nothing`, [id]);
  return `/f/media/${id}.${i.type === 'image/png' ? 'png' : i.type === 'image/jpeg' ? 'jpg' : 'webp'}`;
}

// ── Prix ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un prix prêt à montrer : « $49 », « /month » ; `nom` pour le choisir dans une liste. */
export interface PrixAffiche { id: string; offre: string; nom: string; montant: string; rythme: string; devise: string }
type LignePrix = { id: string; offre: string; label: string; type: string; amount_cents: number; currency: string; interval: string | null; interval_count: number; installments: number | null };

function afficher(p: LignePrix): PrixAffiche {
  const m = montant(p.amount_cents, p.currency), r = rythme(p);
  const enPlusieurs = p.type === 'payment_plan';
  return { id: p.id, offre: p.offre, devise: p.currency, montant: m, rythme: r, nom: `${p.offre}${p.label ? `, ${p.label}` : ''} (${enPlusieurs ? r : `${m}${r}`})` };
}
const PRIX = `select p.id, o.name as offre, p.label, p.type, p.amount_cents, p.currency, p.interval, p.interval_count, p.installments
  from prices p join offers o on o.id = p.offer_id where p.archived_at is null and o.archived_at is null`;

/** Les prix des offres en vente, pour les listes de choix. */
export const prixAuChoix = async (): Promise<PrixAffiche[]> => (await q<LignePrix>(`${PRIX} order by lower(o.name), p.position, p.created_at`)).map(afficher);
export async function prixParId(ids: string[]): Promise<Record<string, PrixAffiche>> {
  const bons = [...new Set(ids.filter(estUuid))];
  if (!bons.length) return {};
  return Object.fromEntries((await q<LignePrix>(`${PRIX} and p.id = any($1::uuid[])`, [bons])).map((p) => [p.id, afficher(p)]));
}

export interface PrixEtape { price_id: string; role: 'main' | 'bump'; headline: string | null; description: string | null }
export const prixDeEtape = async (etapeId: string): Promise<PrixEtape[]> =>
  q<PrixEtape>(`select price_id, role, headline, description from step_prices where step_id = $1 order by role desc, position`, [etapeId]);

export interface EntreePrix { main: string[]; bumps: { price_id: string; headline: string; description: string }[] }

/** Ce que vend une étape. Les prix se relisent en base : un prix archivé ou inconnu est refusé, une seule devise par étape. */
export async function enregistrerPrix(etapeId: string, e: EntreePrix): Promise<Retour> {
  const etape = await lireEtape(etapeId);
  if (!etape) return refus('This step no longer exists.');
  const offre = etape.kind === 'upsell' || etape.kind === 'downsell';
  if (!offre && etape.kind !== 'checkout') return refus('This step doesn’t sell anything.');
  const main = [...new Set(e.main)], bumps = offre ? [] : e.bumps;
  if (main.length > (offre ? 1 : 10) || bumps.length > 10) return refus(offre ? 'Choose one price.' : 'Ten prices and ten add-ons at most.');
  if (new Set(bumps.map((b) => b.price_id)).size !== bumps.length) return refus('The same add-on is listed twice.');
  if (bumps.some((b) => main.includes(b.price_id))) return refus('A price is either sold by this checkout or an add-on, not both.');
  if (bumps.length && !main.length) return refus('Choose at least one price to sell before the add-ons.');
  const connus = await prixParId([...main, ...bumps.map((b) => b.price_id)]);
  if ([...main, ...bumps.map((b) => b.price_id)].some((p) => !connus[p])) return refus('One of these prices is no longer for sale. Choose another one.');
  if (new Set(Object.values(connus).map((p) => p.devise)).size > 1) return refus('All the prices of a checkout must use the same currency.');
  await tx(async (t) => {
    await t(`delete from step_prices where step_id = $1`, [etapeId]);
    for (const [i, p] of main.entries()) await t(`insert into step_prices (step_id, price_id, role, position) values ($1,$2,'main',$3)`, [etapeId, p, i]);
    for (const [i, b] of bumps.entries()) await t(`insert into step_prices (step_id, price_id, role, position, headline, description) values ($1,$2,'bump',$3,$4,$5)`,
      [etapeId, b.price_id, i, b.headline.trim().slice(0, 120) || null, b.description.trim().slice(0, 600) || null]);
  });
  return { ok: true };
}
