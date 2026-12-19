// Le moteur des automatisations : faire entrer un contact, faire avancer son passage d'étape en étape, l'arrêter.
//
// Un passage avance dans une tâche (« automatisations.avancer ») qui peut être rejouée, doublée ou en retard sans dégât :
// - un seul exécutant à la fois par passage (colonne verrou) ;
// - chaque étape s'inscrit dans automation_run_steps avant d'agir, et une étape inscrite comme finie ne repart jamais ;
// - l'automatisation et le passage sont relus avant chaque étape : une modification, une pause ou une sortie décidée
//   pendant que le contact avance prend effet tout de suite ;
// - la position est l'identifiant de l'étape, jamais son rang.
import 'server-only';
import { q, one } from '../../db';
import { fuseau } from '../../config';
import { contactParId, type Contact } from '../contacts';
import { emettre, type Evenement } from '../evenements';
import { planifier } from '../taches';
import { aplatir, enAmont, suivante, suivantes, trouver } from './arbre';
import { emailDejaLu, evaluer } from './conditions';
import { executer, SANS_REPRISE, type Resultat } from './execution';
import { unCorrespond } from './filtre';
import { prochainCreneau, versUtc } from './heures';
import { lireEtapes, MINUTES, type Declencheur, type Etape, type EtapeDe } from './modele';

// ── Les garde-fous ──────────────────────────────────────────────────────────────────────────────────────────
/** Entrées d'un même contact dans une même automatisation, par 24 heures. */
const ENTREES_MAX = 20;
/** Une automatisation qui se relance elle-même par d'autres est coupée, sauf si un jour entier les sépare. */
const CHAINE_MAX = 20;
/** Avant chaque nouvel essai d'une étape qui a échoué ; après le dernier, le contact passe à la suite. */
const REPRISES_MIN = [1, 5, 30];
const ETAPES_PAR_TOUR = 60;
const DUREE_TOUR_MS = 20_000;
const PANNES_MAX = 5;

export const RAISONS = {
  supprime: 'The contact was deleted',
  sorti: 'Taken out by the team',
  arretes: 'Everyone was stopped by the team',
  sortie: 'Reached an Exit step',
  delai: 'The wait ran out',
  objectif: 'Reached the goal step without meeting it',
  boucle: 'Stopped: this automation was starting itself over and over',
} as const;

type Curseur = { step: string | null; next: string[] };
interface Attente { genre: 'temps' | 'evenement' | 'objectif' | 'reprise'; events?: Declencheur[]; on_timeout?: 'continue' | 'exit' }

interface Passage {
  id: string; automation_id: string; contact_id: string; status: string; cursor: Curseur; attente: Attente | null;
  recu: number | null; saut: string | null; essai: boolean; du: boolean; resume_at: string | null;
  active: boolean; name: string; steps: unknown;
}

// La clé ne sert qu'à ne pas doubler une même reprise. Elle change à chaque position : une tâche qui se replanifierait
// sous sa propre clé serait effacée en se terminant.
const reprendre = (passage: string, motif: string, quand = new Date()) =>
  planifier('automatisations.avancer', { run: passage }, quand, `automatisation:${passage}:${motif}`);

// ── Entrer ──────────────────────────────────────────────────────────────────────────────────────────────────
export type Entree = { passage: string; refus?: undefined } | { refus: string; passage?: undefined };

export async function entrer(automatisation: string, contactId: string, o: { evenement?: number; origine?: string } = {}): Promise<Entree> {
  const a = await one<{ active: boolean; reentry: boolean; steps: unknown }>(`select active, reentry, steps from automations where id = $1`, [automatisation]);
  if (!a) return { refus: 'This automation no longer exists.' };
  if (!a.active) return { refus: 'This automation is off.' };
  if (!(await contactParId(contactId))) return { refus: 'This contact no longer exists.' };

  // Le même événement rejoué : le passage existe déjà. S'il n'a pas encore avancé (arrêt entre les deux), on le relance.
  if (o.evenement) {
    const deja = await one<{ id: string; neuf: boolean }>(
      `select id, status = 'running' and not exists (select 1 from automation_run_steps s where s.run_id = automation_runs.id) as neuf
       from automation_runs where automation_id = $1 and event_id = $2`, [automatisation, o.evenement]);
    if (deja) { if (deja.neuf) await reprendre(deja.id, 'debut'); return { refus: 'Already entered for this event.' }; }
  }

  const avant = await one<{ en_cours: boolean; passe: boolean; pendant: boolean; jour: number }>(
    `select coalesce(bool_or(status in ('running','waiting')), false) as en_cours,
            count(*) > 0 as passe,
            -- L'événement est arrivé alors que le contact était encore dedans : il ne compte pas, même lu plus tard.
            coalesce(bool_or(ended_at >= (select e.at from events e where e.id = $3)), false) as pendant,
            (count(*) filter (where started_at > now() - interval '24 hours'))::int as jour
     from automation_runs where automation_id = $1 and contact_id = $2 and not essai`, [automatisation, contactId, o.evenement ?? null]);
  if (avant!.en_cours || avant!.pendant) return { refus: 'Already in this automation.' };
  if (avant!.passe && !a.reentry) return { refus: 'Already went through this automation.' };

  const origine = o.origine ?? (o.evenement ? await passageAuteur(o.evenement) : null);
  if (Number(avant!.jour) >= ENTREES_MAX || (origine && await enBoucle(automatisation, origine))) {
    // Une seule ligne par jour, pour que l'équipe voie la coupure sans en être inondée.
    await q(`insert into automation_runs (automation_id, contact_id, cursor, status, raison, event_id, origine, ended_at)
             select $1::uuid, $2::uuid, '{"step":null,"next":[]}'::jsonb, 'stopped', $3::text, $4::bigint, $5::uuid, now()
             where not exists (select 1 from automation_runs where automation_id = $1::uuid and contact_id = $2::uuid and raison = $3::text and started_at > now() - interval '24 hours')
             on conflict do nothing`, [automatisation, contactId, RAISONS.boucle, o.evenement ?? null, origine]);
    return { refus: 'This would start over and over.' };
  }

  const passage = await ouvrir(automatisation, contactId, lireEtapes(a.steps), { ...o, origine });
  if (!passage) return { refus: 'Already in this automation.' };
  await reprendre(passage, 'debut');
  await emettre(contactId, 'automation.entered', { automation_id: automatisation });
  return { passage };
}

async function ouvrir(automatisation: string, contactId: string, etapes: Etape[], o: { evenement?: number; origine?: string | null; essai?: boolean }): Promise<string | null> {
  const r = await one<{ id: string }>(
    `insert into automation_runs (automation_id, contact_id, cursor, event_id, origine, essai) values ($1, $2, $3::text::jsonb, $4, $5, $6)
     on conflict do nothing returning id`,
    [automatisation, contactId, JSON.stringify(curseur(etapes, etapes[0]?.id ?? null)), o.evenement ?? null, o.origine ?? null, o.essai ?? false]);
  return r?.id ?? null;
}

// Le passage dont une étape était en train d'agir quand l'événement a été écrit : c'est elle qui l'a provoqué.
async function passageAuteur(evenement: number): Promise<string | null> {
  const r = await one<{ id: string }>(
    `select r.id from events e join automation_runs r on r.contact_id = e.contact_id join automation_run_steps s on s.run_id = r.id
     where e.id = $1 and s.type not in ('wait','if','goal') and s.started_at <= e.at and (s.finished_at is null or s.finished_at >= e.at)
     order by s.started_at desc limit 1`, [evenement]);
  return r?.id ?? null;
}

async function enBoucle(automatisation: string, origine: string): Promise<boolean> {
  const r = await one<{ revient: boolean; n: number }>(
    `with recursive lignee as (
       select id, automation_id, origine, started_at, 1 as n from automation_runs where id = $2
       union all
       select r.id, r.automation_id, r.origine, r.started_at, l.n + 1 from automation_runs r join lignee l on r.id = l.origine where l.n < $3
     )
     select coalesce(bool_or(automation_id = $1 and started_at > now() - interval '24 hours'), false) as revient, count(*)::int as n from lignee`,
    [automatisation, origine, CHAINE_MAX]);
  return r!.revient || Number(r!.n) >= CHAINE_MAX;
}

// ── Écouter ─────────────────────────────────────────────────────────────────────────────────────────────────
// Ce qu'un événement change pour les passages en cours de ce contact : un objectif atteint, une attente finie. En pause,
// l'arrivée est notée ; le contact repart quand l'automatisation est rallumée.
export async function noterEvenement(e: Evenement): Promise<void> {
  const passages = await q<{ id: string; cursor: Curseur; attente: Attente | null; status: string; steps: unknown; active: boolean; nouveau: boolean; apres: boolean }>(
    `select r.id, r.cursor, r.attente, r.status, a.steps, a.active,
       case when r.event_id is not null then r.event_id < e.id else r.started_at <= e.at end as nouveau,
       coalesce((select s.started_at <= e.at from automation_run_steps s where s.run_id = r.id and s.step_id = r.cursor->>'step'), false) as apres
     from automation_runs r join automations a on a.id = r.automation_id join events e on e.id = $2
     where r.contact_id = $1 and r.status in ('running','waiting') and not r.essai`, [e.contact_id, e.id]);
  for (const p of passages) {
    const etapes = lireEtapes(p.steps);
    const ici = position(etapes, p.cursor);
    let vu = false;
    if (p.nouveau && ici) {
      for (const but of aplatir(etapes)) {
        if (but.type !== 'goal' || !(but.id === ici || enAmont(etapes, ici, but.id)) || !(await unCorrespond(but.events, e, p.id))) continue;
        await q(`update automation_runs set saut = $2 where id = $1 and saut is null and status in ('running','waiting')`, [p.id, but.id]);
        vu = true;
        break;
      }
    }
    if (!vu && p.apres && p.status === 'waiting' && p.attente?.events && await unCorrespond(p.attente.events, e, p.id)) {
      await q(`update automation_runs set recu = $2 where id = $1 and recu is null and status = 'waiting'`, [p.id, e.id]);
      vu = true;
    }
    if (vu && p.active) await reprendre(p.id, `e${e.id}`);
  }
}

// Les automatisations allumées que cet événement déclenche.
export async function declencher(e: Evenement): Promise<void> {
  const candidates = await q<{ id: string; triggers: Declencheur[] }>(
    `select id, triggers from automations where active and triggers @> $1::text::jsonb order by created_at`, [JSON.stringify([{ type: e.type }])]);
  for (const a of candidates) if (await unCorrespond(a.triggers, e)) await entrer(a.id, e.contact_id!, { evenement: e.id });
}

// ── Avancer ─────────────────────────────────────────────────────────────────────────────────────────────────
const curseur = (etapes: Etape[], id: string | null): Curseur => ({ step: id, next: id ? suivantes(etapes, id) : [] });

// Où en est vraiment le contact : son étape, ou, si elle a été supprimée, la première de celles qui la suivaient.
function position(etapes: Etape[], c: Curseur): string | null {
  if (c.step && trouver(etapes, c.step)) return c.step;
  const restent = new Set(aplatir(etapes).map((e) => e.id));
  return c.next.find((id) => restent.has(id)) ?? null;
}

export async function avancer(passage: string): Promise<void> {
  const pris = await one(
    `update automation_runs set verrou = now() + interval '4 minutes'
     where id = $1 and status in ('running','waiting') and (verrou is null or verrou < now()) returning id`, [passage]);
  if (!pris) {
    // Un autre exécutant s'en occupe : on repasse, au cas où l'événement serait arrivé juste après sa dernière lecture.
    if (await one(`select 1 from automation_runs where id = $1 and status in ('running','waiting')`, [passage])) {
      await planifier('automatisations.avancer', { run: passage }, new Date(Date.now() + 20_000));
    }
    return;
  }
  try {
    await derouler(passage);
    await q(`update automation_runs set verrou = null, essais = 0 where id = $1`, [passage]);
  } catch (err) {
    const r = await one<{ essais: number }>(`update automation_runs set verrou = null, essais = essais + 1 where id = $1 returning essais`, [passage]);
    if (r && Number(r.essais) >= PANNES_MAX) { await terminer(passage, 'failed', (err as Error).message.slice(0, 300)); return; }
    throw err;
  }
}

async function lirePassage(id: string): Promise<Passage | null> {
  return one<Passage>(
    `select r.id, r.automation_id, r.contact_id, r.status, r.cursor, r.attente, r.recu, r.saut, r.essai, r.resume_at,
       coalesce(r.resume_at <= now(), false) as du, a.active, a.name, a.steps
     from automation_runs r join automations a on a.id = r.automation_id where r.id = $1`, [id]);
}

async function derouler(id: string): Promise<void> {
  const debut = Date.now();
  for (let n = 0; ; n++) {
    const p = await lirePassage(id);
    if (!p || !['running', 'waiting'].includes(p.status)) return;
    const contact = await contactParId(p.contact_id);
    if (!contact) return terminer(id, 'stopped', RAISONS.supprime);
    if (!p.active && !p.essai) return; // en pause : reveiller() le relancera
    if (n >= ETAPES_PAR_TOUR || Date.now() - debut > DUREE_TOUR_MS) { await planifier('automatisations.avancer', { run: id }); return; }

    const etapes = lireEtapes(p.steps);
    if (p.saut) { await sauter(p, etapes); continue; }

    if (p.status === 'waiting') {
      const reprise = p.attente?.genre === 'reprise';
      if (!p.recu && !p.du) {
        // Toujours en attente. La tâche qui l'en sortira est reposée, au cas où l'arrêt serait tombé juste avant elle.
        if (p.resume_at) await reprendre(id, `${p.cursor.step}${reprise ? ':r' : ''}`, new Date(p.resume_at));
        return;
      }
      if (!reprise) {
        const par = p.recu ? 'event' : p.attente?.genre === 'evenement' ? 'timeout' : 'time';
        if (p.cursor.step) await finirEtape(id, p.cursor.step, 'done', { by: par });
        if (par === 'timeout' && p.attente?.on_timeout === 'exit') return terminer(id, 'done', RAISONS.delai);
      }
      // Une attente supprimée entre-temps : le contact l'a terminée à l'heure prévue, et passe à ce qui la suivait.
      const existe = p.cursor.step !== null && trouver(etapes, p.cursor.step) !== null;
      await aller(id, etapes, reprise || !existe ? position(etapes, p.cursor) : suivante(etapes, p.cursor.step!));
      continue;
    }

    const ici = position(etapes, p.cursor);
    const e = trouver(etapes, ici);
    if (!ici || !e) return terminer(id, 'done', null);
    if (ici !== p.cursor.step) { await aller(id, etapes, ici); continue; }

    const faite = await one<{ status: string; result: { branch?: 'yes' | 'no' }; attempts: number }>(
      `select status, result, attempts from automation_run_steps where run_id = $1 and step_id = $2`, [id, e.id]);
    if (faite && ['done', 'skipped', 'failed'].includes(faite.status)) {
      // Déjà passée (une étape déplacée derrière lui, une tâche rejouée) : on ne la refait pas, on la traverse.
      if (e.type === 'exit') return terminer(id, 'done', RAISONS.sortie);
      await aller(id, etapes, (e.type === 'if' && e[faite.result.branch ?? 'no'][0]?.id) || suivante(etapes, e.id));
      continue;
    }

    switch (e.type) {
      case 'if': {
        const branche = await evaluer(e, contact, id) ? 'yes' : 'no';
        await noterEtape(id, e, 'done', { branch: branche });
        await aller(id, etapes, e[branche][0]?.id ?? suivante(etapes, e.id));
        continue;
      }
      case 'wait': {
        if (p.essai) { await noterEtape(id, e, 'done', { by: 'test' }); await aller(id, etapes, suivante(etapes, e.id)); continue; }
        const a = await attente(e, id);
        if (!a) { await noterEtape(id, e, 'done', { by: 'time' }); await aller(id, etapes, suivante(etapes, e.id)); continue; }
        await noterEtape(id, e, 'waiting');
        return seposer(id, etapes, e.id, a.jusqua, a.attente);
      }
      case 'goal': {
        if (p.essai || e.otherwise === 'continue') { await noterEtape(id, e, 'done', { by: 'passed' }); await aller(id, etapes, suivante(etapes, e.id)); continue; }
        if (e.otherwise === 'exit') { await noterEtape(id, e, 'done', { by: 'passed' }); return terminer(id, 'done', RAISONS.objectif); }
        await noterEtape(id, e, 'waiting');
        return seposer(id, etapes, e.id, null, { genre: 'objectif', events: e.events });
      }
      case 'exit':
        await noterEtape(id, e, 'done');
        return terminer(id, 'done', RAISONS.sortie);
      default: {
        if (faite?.status === 'started' && SANS_REPRISE.has(e.type)) {
          await finirEtape(id, e.id, 'failed', { reason: 'Interrupted. Not sent again, to avoid a duplicate.' });
          await aller(id, etapes, suivante(etapes, e.id));
          continue;
        }
        const essai = await commencerEtape(id, e);
        let r: Resultat;
        try {
          r = await executer(e, {
            contact, passage: id, essai: p.essai, automatisation: { id: p.automation_id, name: p.name },
            commencer: async (autre) => (await entrer(autre, p.contact_id, { origine: id })).refus ?? null,
          });
        } catch (err) {
          r = { statut: 'failed', raison: (err as Error).message.slice(0, 300), reessayer: true };
        }
        if (r.statut === 'failed' && r.reessayer && !p.essai && essai <= REPRISES_MIN.length) {
          const quand = new Date(Date.now() + REPRISES_MIN[essai - 1] * 60_000);
          await q(`update automation_run_steps set status = 'retrying', finished_at = now(), result = $3::text::jsonb where run_id = $1 and step_id = $2`, [id, e.id, JSON.stringify({ reason: r.raison })]);
          return seposer(id, etapes, e.id, quand, { genre: 'reprise' });
        }
        await finirEtape(id, e.id, r.statut, { ...r.donnees, ...(r.raison ? { reason: r.raison } : {}) });
        await aller(id, etapes, suivante(etapes, e.id));
      }
    }
  }
}

// L'objectif est atteint : ce qui précède est abandonné, le contact reprend juste après lui.
async function sauter(p: Passage, etapes: Etape[]): Promise<void> {
  const but = trouver(etapes, p.saut), ici = position(etapes, p.cursor);
  const valable = but?.type === 'goal' && ici && (ici === but.id || enAmont(etapes, ici, but.id))
    && !(await one(`select 1 from automation_run_steps where run_id = $1 and step_id = $2 and status not in ('waiting')`, [p.id, but.id]));
  await q(`update automation_runs set saut = null where id = $1`, [p.id]);
  if (!valable) return;
  await q(`update automation_run_steps set status = 'done', finished_at = now(), result = result || '{"by":"goal"}'::jsonb
           where run_id = $1 and status in ('waiting','retrying')`, [p.id]);
  await noterEtape(p.id, but, 'done', { by: 'goal' });
  await aller(p.id, etapes, suivante(etapes, but.id));
}

// Jusqu'à quand attendre, et quoi. null : rien à attendre (date passée, e-mail déjà ouvert).
async function attente(e: EtapeDe<'wait'>, passage: string): Promise<{ jusqua: Date | null; attente: Attente } | null> {
  const dans = (d: { amount: number; unit: keyof typeof MINUTES }) => new Date(Date.now() + d.amount * MINUTES[d.unit] * 60_000);
  switch (e.mode) {
    case 'duration': return { jusqua: dans(e), attente: { genre: 'temps' } };
    case 'date': {
      const t = e.at ? versUtc(e.at, fuseau()) : null;
      return t && t > new Date() ? { jusqua: t, attente: { genre: 'temps' } } : null;
    }
    case 'weekday': {
      const t = prochainCreneau(e.days, e.time, fuseau());
      return t ? { jusqua: t, attente: { genre: 'temps' } } : null;
    }
    case 'event': {
      if (!e.event) return null;
      const vise = e.event.filter.email_step;
      if (vise && !e.event.filter.url && (e.event.type === 'email.opened' || e.event.type === 'email.clicked')
        && await emailDejaLu(passage, e.event.type === 'email.opened' ? 'opened' : 'clicked', vise)) return null;
      return { jusqua: dans(e), attente: { genre: 'evenement', events: [e.event], on_timeout: e.on_timeout } };
    }
  }
}

// ── Les écritures ───────────────────────────────────────────────────────────────────────────────────────────
// Toutes ne touchent qu'un passage encore en cours : une sortie décidée pendant ce temps ne s'annule pas.
async function aller(passage: string, etapes: Etape[], vers: string | null): Promise<void> {
  if (!vers) return terminer(passage, 'done', null);
  await q(`update automation_runs set cursor = $2::text::jsonb, status = 'running', resume_at = null, attente = null, recu = null, updated_at = now()
           where id = $1 and status in ('running','waiting')`, [passage, JSON.stringify(curseur(etapes, vers))]);
}

async function seposer(passage: string, etapes: Etape[], etape: string, jusqua: Date | null, a: Attente): Promise<void> {
  const r = await q(`update automation_runs set cursor = $2::text::jsonb, status = 'waiting', resume_at = $3, attente = $4::text::jsonb, recu = null, updated_at = now()
                     where id = $1 and status in ('running','waiting') returning id`,
    [passage, JSON.stringify(curseur(etapes, etape)), jusqua?.toISOString() ?? null, JSON.stringify(a)]);
  if (r.length && jusqua) await reprendre(passage, `${etape}${a.genre === 'reprise' ? ':r' : ''}`, jusqua);
}

async function noterEtape(passage: string, e: Etape, statut: 'done' | 'waiting', resultat: Record<string, unknown> = {}): Promise<void> {
  await q(`insert into automation_run_steps (run_id, step_id, type, status, result, finished_at) values ($1, $2, $3, $4::text, $5::text::jsonb, case when $4::text = 'waiting' then null else now() end)
           on conflict (run_id, step_id) do update set status = excluded.status, result = excluded.result, finished_at = excluded.finished_at
           where automation_run_steps.status in ('started','waiting','retrying')`, [passage, e.id, e.type, statut, JSON.stringify(resultat)]);
}

// Inscrit l'étape avant d'agir ; renvoie le numéro de l'essai.
async function commencerEtape(passage: string, e: Etape): Promise<number> {
  const r = await one<{ attempts: number }>(
    `insert into automation_run_steps (run_id, step_id, type) values ($1, $2, $3)
     on conflict (run_id, step_id) do update set status = 'started', attempts = automation_run_steps.attempts + 1, started_at = now(), finished_at = null
     returning attempts`, [passage, e.id, e.type]);
  return Number(r!.attempts);
}

async function finirEtape(passage: string, etape: string, statut: 'done' | 'skipped' | 'failed', resultat: Record<string, unknown>): Promise<void> {
  await q(`update automation_run_steps set status = $3, result = $4::text::jsonb, finished_at = now() where run_id = $1 and step_id = $2 and status in ('started','waiting','retrying')`,
    [passage, etape, statut, JSON.stringify(resultat)]);
}

async function terminer(passage: string, statut: 'done' | 'stopped' | 'failed', raison: string | null): Promise<void> {
  await clore(`id = $1`, passage, statut, raison);
}

// Ferme un passage (ou tous ceux d'une automatisation), et l'étape où il attendait. Renvoie le nombre de passages fermés.
async function clore(ou: 'id = $1' | 'automation_id = $1', cle: string, statut: string, raison: string | null): Promise<number> {
  const r = await q<{ id: string }>(
    `update automation_runs set status = $2, raison = $3, ended_at = now(), updated_at = now(), resume_at = null, attente = null, saut = null, recu = null
     where ${ou} and status in ('running','waiting') returning id`, [cle, statut, raison]);
  await q(`update automation_run_steps s set status = 'skipped', finished_at = now() from automation_runs r
           where r.id = s.run_id and r.${ou} and r.status in ('done','stopped','failed') and s.status in ('waiting','retrying')`, [cle]);
  return r.length;
}

export const sortir = async (passage: string): Promise<boolean> => (await clore('id = $1', passage, 'stopped', RAISONS.sorti)) > 0;
export const arreterTous = (automatisation: string): Promise<number> => clore('automation_id = $1', automatisation, 'stopped', RAISONS.arretes);

// ── Pause, arrêt, essai ─────────────────────────────────────────────────────────────────────────────────────
// Après une pause : relance ce qui devait avancer pendant qu'elle était éteinte. Les attentes encore à venir ont
// toujours leur tâche.
export async function reveiller(automatisation: string, apres?: string): Promise<void> {
  const LOT = 200;
  const r = await q<{ id: string }>(
    `select r.id from automation_runs r join automations a on a.id = r.automation_id
     where r.automation_id = $1 and a.active and ($2::uuid is null or r.id > $2)
       and (r.status = 'running' or (r.status = 'waiting' and (r.resume_at <= now() or r.recu is not null or r.saut is not null)))
     order by r.id limit $3`, [automatisation, apres ?? null, LOT]);
  for (const p of r) await reprendre(p.id, 'reveil');
  if (r.length === LOT) await planifier('automatisations.reveiller', { automation: automatisation, apres: r.at(-1)!.id });
}

// Un essai sur un contact choisi : tout part pour de vrai à ce contact, les attentes sont sautées, rien n'est compté.
export async function essayer(automatisation: string, contact: Contact): Promise<string | null> {
  const a = await one<{ steps: unknown }>(`select steps from automations where id = $1`, [automatisation]);
  if (!a) return null;
  const passage = await ouvrir(automatisation, contact.id, lireEtapes(a.steps), { essai: true });
  if (passage) await avancer(passage);
  return passage;
}
