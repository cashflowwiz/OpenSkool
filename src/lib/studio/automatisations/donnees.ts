// Les automatisations vues de l'administration : la liste, l'éditeur, les personnes. Les pages et les actions passent
// par ici ; le moteur (moteur.ts) fait avancer les contacts.
import 'server-only';
import { q, one } from '../../db';
import { fuseau } from '../../config';
import { planifier } from '../taches';
import { adressePostalePosee } from '../messages/envoi';
import { sequencesAuChoix } from '../messages/sequences';
import { manqueSms } from '../sms/reglages';
import { champsPersonnalises } from '../contacts-outils/champs';
import { aplatir, renommer, trouver } from './arbre';
import { ErreurSaisie, lireDeclencheurs, lireEtapes, LIMITES, type Choix, type Declencheur, type Etape } from './modele';
import { MODELES } from './modeles';
import { phraseEtape, phraseEvenement } from './phrases';
import { problemes, type Probleme } from './problemes';

export interface Automatisation {
  id: string; name: string; active: boolean; reentry: boolean; version: number;
  triggers: Declencheur[]; steps: Etape[]; updated_at: string;
}

export async function choix(): Promise<Choix> {
  const [tags, champs, offres, cours, lecons, sequences, tunnels, pages, automatisations, adresse, sms] = await Promise.all([
    q<Choix['tags'][number]>(`select id, name from tags order by lower(name)`),
    champsPersonnalises(),
    q<Choix['offres'][number]>(`select id, name, archived_at is not null as archive from offers order by lower(name)`),
    q<Choix['cours'][number]>(`select id, title from products order by position, title`),
    q<Choix['lecons'][number]>(`select l.id, l.title, l.product_id as course_id from lessons l join sections s on s.id = l.section_id order by s.position, l.position`),
    sequencesAuChoix(),
    q<Choix['tunnels'][number]>(`select id, name from funnels where archived_at is null order by lower(name)`),
    q<Choix['pages'][number]>(`select p.id, p.name, p.funnel_id from funnel_steps p join funnels f on f.id = p.funnel_id where f.archived_at is null order by p.position`),
    q<Choix['automatisations'][number]>(`select id, name from automations order by lower(name)`),
    adressePostalePosee(),
    manqueSms(),
  ]);
  return { tags, champs: champs.map((c) => ({ key: c.key, label: c.label, type: c.type, options: Array.isArray(c.options) ? c.options : [] })), offres, cours, lecons, sequences, tunnels, pages, automatisations,
    manque: { email: adresse ? null : 'Add your postal address in Settings, under Sender: emails can’t go out without it.', sms } };
}

export interface LigneAutomatisation { id: string; name: string; active: boolean; declencheurs: string[]; en_cours: number; termines: number; aCorriger: boolean }

export async function listeAutomatisations(): Promise<LigneAutomatisation[]> {
  const rows = await q<Automatisation & { en_cours: number; termines: number }>(
    `select a.id, a.name, a.active, a.triggers, a.steps,
       (select count(*) from automation_runs r join contacts c on c.id = r.contact_id where r.automation_id = a.id and r.status in ('running','waiting') and not r.essai and c.deleted_at is null)::int as en_cours,
       (select count(*) from automation_runs r where r.automation_id = a.id and r.status = 'done' and not r.essai)::int as termines
     from automations a order by a.created_at desc`);
  if (!rows.length) return [];
  const c = await choix();
  return rows.map((a) => ({
    id: a.id, name: a.name, active: a.active, en_cours: Number(a.en_cours), termines: Number(a.termines),
    declencheurs: a.triggers.map((d) => phraseEvenement(d, c)),
    aCorriger: a.active && problemes(a, c, fuseau()).length > 0,
  }));
}

export async function lireAutomatisation(id: string): Promise<Automatisation | null> {
  return one<Automatisation>(`select id, name, active, reentry, version, triggers, steps, updated_at from automations where id = $1`, [id]);
}

export async function creerAutomatisation(nom: string, modele: string | null): Promise<string> {
  const m = MODELES.find((x) => x.id === modele);
  const { triggers, steps } = m ? m.faire() : { triggers: [], steps: [] };
  const r = await one<{ id: string }>(`insert into automations (name, triggers, steps, reentry) values ($1, $2::text::jsonb, $3::text::jsonb, $4) returning id`,
    [nom, JSON.stringify(triggers), JSON.stringify(steps), m?.reentry ?? false]);
  return r!.id;
}

export type Enregistrement = { version: number; problemes: Probleme[] } | { erreur: string; problemes?: Probleme[] };

// Enregistre le fil envoyé par l'éditeur. Une automatisation allumée ne s'enregistre que sans erreur : les contacts y
// passent déjà. Les étapes gardent leur identifiant, donc les passages en cours retrouvent leur place.
export async function enregistrerFil(id: string, version: unknown, brut: { triggers: unknown; steps: unknown }): Promise<Enregistrement> {
  if (typeof version !== 'number' || !Number.isInteger(version)) return { erreur: 'Reload the page and try again.' };
  let triggers: Declencheur[], steps: Etape[];
  try {
    triggers = lireDeclencheurs(brut.triggers);
    steps = lireEtapes(brut.steps);
  } catch (e) {
    if (e instanceof ErreurSaisie) return { erreur: e.message };
    throw e;
  }
  const t = JSON.stringify(triggers), s = JSON.stringify(steps);
  if (s.length > LIMITES.poids) return { erreur: 'This automation is too large. Split it in two.' };
  const a = await lireAutomatisation(id);
  if (!a) return { erreur: 'This automation no longer exists.' };
  const ps = problemes({ id, triggers, steps }, await choix(), fuseau());
  if (a.active && ps.length) return { erreur: 'This automation is on. Fix what’s missing, or turn it off before saving.', problemes: ps };
  const r = await one<{ version: number }>(
    `update automations set triggers = $3::text::jsonb, steps = $4::text::jsonb, version = version + 1, updated_at = now() where id = $1 and version = $2 returning version`, [id, version, t, s]);
  if (!r) return { erreur: 'This automation was changed in another window. Reload the page to see the latest version.' };
  return { version: Number(r.version), problemes: ps };
}

export async function activer(id: string): Promise<{ erreur?: string; problemes?: Probleme[] }> {
  const a = await lireAutomatisation(id);
  if (!a) return { erreur: 'This automation no longer exists.' };
  const ps = problemes(a, await choix(), fuseau());
  if (ps.length) return { erreur: ps.length === 1 ? 'One thing to fix before turning it on.' : `${ps.length} things to fix before turning it on.`, problemes: ps };
  await q(`update automations set active = true, updated_at = now() where id = $1`, [id]);
  await planifier('automatisations.reveiller', { automation: id });
  return {};
}
// Éteindre met en pause : plus personne n'entre, ceux qui sont dedans restent où ils sont jusqu'à la reprise.
export const eteindre = (id: string) => q(`update automations set active = false, updated_at = now() where id = $1`, [id]);

export async function regler(id: string, nom: string, reentry: boolean): Promise<void> {
  await q(`update automations set name = $2, reentry = $3, updated_at = now() where id = $1`, [id, nom, reentry]);
}
export const supprimerAutomatisation = (id: string) => q(`delete from automations where id = $1`, [id]);

export async function dupliquerAutomatisation(id: string): Promise<string | null> {
  const a = await lireAutomatisation(id);
  if (!a) return null;
  const r = await one<{ id: string }>(`insert into automations (name, triggers, steps, reentry) values ($1, $2::text::jsonb, $3::text::jsonb, $4) returning id`,
    [`${a.name.slice(0, 113)} (copy)`, JSON.stringify(a.triggers), JSON.stringify(renommer(a.steps)), a.reentry]);
  return r!.id;
}

// ── Les personnes ───────────────────────────────────────────────────────────────────────────────────────────
// Combien de contacts se trouvent à chaque étape, pour les cartes de l'éditeur.
export async function parEtape(id: string): Promise<Record<string, number>> {
  const rows = await q<{ etape: string | null; n: number }>(
    `select r.cursor->>'step' as etape, count(*)::int as n from automation_runs r join contacts c on c.id = r.contact_id
     where r.automation_id = $1 and r.status in ('running','waiting') and not r.essai and c.deleted_at is null group by 1`, [id]);
  return Object.fromEntries(rows.filter((r) => r.etape).map((r) => [r.etape!, Number(r.n)]));
}

export type FiltrePersonnes = 'progress' | 'finished' | 'stopped' | 'tests';
export interface Personne {
  id: string; contact_id: string; nom: string; email: string | null; status: string; essai: boolean;
  ou: string; depuis: string; reprise: string | null; raison: string | null; enReprise: boolean; attendEvenement: boolean; debut: string;
}
const PAR_PAGE = 50;
const FILTRES_SQL: Record<FiltrePersonnes, string> = {
  progress: `r.status in ('running','waiting') and not r.essai`, finished: `r.status = 'done' and not r.essai`,
  stopped: `r.status in ('stopped','failed') and not r.essai`, tests: 'r.essai',
};

export async function comptesPersonnes(id: string): Promise<Record<FiltrePersonnes, number>> {
  const r = await one<Record<FiltrePersonnes, number>>(
    `select ${(Object.entries(FILTRES_SQL)).map(([k, v]) => `(count(*) filter (where ${v}))::int as ${k}`).join(', ')}
     from automation_runs r join contacts c on c.id = r.contact_id where r.automation_id = $1 and c.deleted_at is null`, [id]);
  return r!;
}

export async function personnes(a: Automatisation, filtre: FiltrePersonnes, page: number, c: Choix): Promise<{ lignes: Personne[]; suite: boolean }> {
  const rows = await q<{ id: string; contact_id: string; nom: string; email: string | null; status: string; essai: boolean; etape: string | null; depuis: string; resume_at: string | null; raison: string | null; genre: string | null; debut: string }>(
    `select r.id, r.contact_id, coalesce(nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), ''), c.email, c.phone, 'Unknown') as nom, c.email,
       r.status, r.essai, r.cursor->>'step' as etape, coalesce(r.ended_at, s.started_at, r.updated_at) as depuis, r.resume_at, r.raison, r.attente->>'genre' as genre, r.started_at as debut
     from automation_runs r join contacts c on c.id = r.contact_id left join automation_run_steps s on s.run_id = r.id and s.step_id = r.cursor->>'step'
     where r.automation_id = $1 and c.deleted_at is null and ${FILTRES_SQL[filtre]}
     order by coalesce(r.ended_at, r.started_at) desc, r.id limit $2 offset $3`, [a.id, PAR_PAGE + 1, Math.max(0, page - 1) * PAR_PAGE]);
  return {
    suite: rows.length > PAR_PAGE,
    lignes: rows.slice(0, PAR_PAGE).map((r) => {
      const e = trouver(a.steps, r.etape);
      return {
        id: r.id, contact_id: r.contact_id, nom: r.nom, email: r.email, status: r.status, essai: r.essai,
        ou: e ? phraseEtape(e, c, a.steps).titre : r.etape ? 'A step that was removed' : '', depuis: r.depuis, reprise: r.resume_at, raison: r.raison,
        enReprise: r.genre === 'reprise', attendEvenement: r.genre === 'evenement' || r.genre === 'objectif', debut: r.debut,
      };
    }),
  };
}

export interface EtapeParcourue { id: string; titre: string; statut: string; detail: string | null; quand: string }

// Le chemin d'un contact : chaque étape passée, dans l'ordre, avec ce qui en est sorti.
export async function parcours(a: Automatisation, passage: string, c: Choix): Promise<{ nom: string; contact_id: string; etapes: EtapeParcourue[]; status: string; raison: string | null } | null> {
  const r = await one<{ contact_id: string; nom: string; status: string; raison: string | null }>(
    `select r.contact_id, coalesce(nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), ''), c.email, c.phone, 'Unknown') as nom, r.status, r.raison
     from automation_runs r join contacts c on c.id = r.contact_id where r.id = $1 and r.automation_id = $2 and c.deleted_at is null`, [passage, a.id]);
  if (!r) return null;
  const rows = await q<{ step_id: string; type: string; status: string; result: { branch?: string; by?: string; reason?: string; http?: number }; quand: string }>(
    `select step_id, type, status, result, coalesce(finished_at, started_at) as quand from automation_run_steps where run_id = $1 order by started_at, finished_at nulls last`, [passage]);
  const NOMS: Record<string, string> = { event: 'It happened', timeout: 'Time ran out', goal: 'Skipped: the goal was reached', test: 'Skipped during the test' };
  return {
    ...r, etapes: rows.map((s) => {
      const e = trouver(a.steps, s.step_id);
      const detail = s.result.reason ?? (s.result.branch ? (s.result.branch === 'yes' ? 'Yes' : 'No') : s.result.by ? (s.type === 'goal' ? (s.result.by === 'goal' ? 'Goal reached' : 'Not reached') : NOMS[s.result.by] ?? null) : s.result.http ? `Answered ${s.result.http}` : null);
      return { id: s.step_id, titre: e ? phraseEtape(e, c, a.steps).titre : 'A step that was removed', statut: s.status, detail, quand: s.quand };
    }),
  };
}

export const nombreEtapes = (a: Automatisation): number => aplatir(a.steps).length;
