// Les tâches différées du studio : tout ce qui doit se faire plus tard ou hors de la requête (diffuser un événement,
// envoyer l'e-mail suivant d'une séquence, reprendre une automatisation après une attente, renouveler un abonnement,
// renvoyer un webhook). Une seule table (jobs), un seul exécutant, des reprises en cas d'échec.
//
// Le nom d'une tâche est « <module>.<nom> » : le module dit quel fichier la traite (MODULES ci-dessous), le nom quelle
// fonction de son objet `taches`. Chaque gestionnaire doit pouvoir être rejoué sans dégât : une tâche interrompue
// (serveur arrêté) repart après 5 minutes. Une tâche qui se replanifie sous sa propre clé pendant qu'elle tourne garde
// sa suite : la fin du tour ne touche que la ligne qu'il tient encore (locked_until).
//
// Qui exécute : src/instrumentation.ts toutes les 10 secondes sur un serveur qui tourne en continu, la route
// /api/cron sur un hébergeur sans processus permanent (passage(), ci-dessous), et après chaque requête qui en a planifié
// une (bientot()).
import 'server-only';
import { after } from 'next/server';
import { q, one } from '../db';
import { studioOuvert } from '../outils';

export type Gestionnaire = (payload: Record<string, unknown>) => Promise<void>;
type Module = { taches: Record<string, Gestionnaire> };

const MODULES: Record<string, () => Promise<Module>> = {
  evenement: () => import('./ecouteurs'),
  ventes: () => import('./ventes/taches'),
  messages: () => import('./messages/taches'),
  sms: () => import('./sms/taches'),
  automatisations: () => import('./automatisations/taches'),
  webhooks: () => import('./webhooks/taches'),
  affiliation: () => import('./affiliation/taches'),
  reprise: () => import('./reprise/taches'),
};

// Les délais avant chaque nouvel essai ; après le dernier, la tâche est abandonnée (done_at posé, error gardée).
const REPRISES_S = [60, 300, 1800, 7200, 43200];

export async function planifier(kind: string, payload: Record<string, unknown> = {}, quand: Date = new Date(), cle?: string): Promise<void> {
  if (!/^[a-z]+\.[a-z_]+$/.test(kind) || !MODULES[kind.split('.')[0]]) throw new Error(`Unknown task: ${kind}`);
  reveiller();
  if (cle) {
    await q(`insert into jobs (kind, payload, run_at, cle) values ($1, $2, $3, $4)
             on conflict (cle) where done_at is null do update set kind = excluded.kind, payload = excluded.payload, run_at = excluded.run_at,
               attempts = 0, error = null, locked_until = null`,
      [kind, JSON.stringify(payload), quand.toISOString(), cle]);
  } else {
    await q(`insert into jobs (kind, payload, run_at) values ($1, $2, $3)`, [kind, JSON.stringify(payload), quand.toISOString()]);
  }
  if (quand.getTime() <= Date.now() + 1000) bientot();
}

// Retire une tâche en attente (une attente annulée, une newsletter déprogrammée).
export async function annuler(cle: string): Promise<void> {
  await q(`delete from jobs where cle = $1 and done_at is null`, [cle]);
}

const g = globalThis as unknown as { __tachesTour?: { fin: Promise<Bilan>; limite: number }; __tachesEncore?: boolean; __tachesRepos?: number };
interface Bilan { faites: number; echecs: number }

// Le passage régulier. Quand le site n'ouvre que l'espace membre et que rien n'attend, il ne regarde la base qu'une fois
// par heure : une base qui s'endort entre deux visites (Neon, par exemple) n'est pas réveillée chaque minute pour rien.
const REPOS_MS = 3600_000;
export async function passage(dureeMaxMs?: number): Promise<Bilan> {
  if (Date.now() < (g.__tachesRepos ?? 0)) return { faites: 0, echecs: 0 };
  const b = await executerTaches(dureeMaxMs);
  const calme = !(await studioOuvert()) && !(await one(`select 1 from jobs where done_at is null limit 1`));
  g.__tachesRepos = calme ? Date.now() + REPOS_MS : 0;
  return b;
}
export function reveiller(): void { g.__tachesRepos = 0; }

/** Le secret de /api/cron ; un modèle laissé tel quel n'en est pas un. */
export function secretCron(): string | undefined {
  const s = process.env.CRON_SECRET?.trim();
  return s && !s.includes('{') ? s : undefined;
}
/** Vrai quand les tâches passent sans visiteur : le serveur reste allumé (les mêmes conditions que src/instrumentation.ts), ou l'hébergeur appelle /api/cron. */
export const passentSeules = (): boolean => Boolean(secretCron()) || !(process.env.STUDIO_TACHES === 'off' || process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

// Lance l'exécutant juste après la réponse, quand on est dans une requête ; ailleurs (tâche, script), le tour suivant
// de l'exécutant s'en charge.
export function bientot(): void {
  try {
    after(() => executerTaches().catch((e) => console.error('[taches]', (e as Error).message)));
  } catch {
    /* hors d'une requête */
  }
}

// Un seul tour à la fois dans un processus. Celui qui arrive pendant un tour l'attend : sur un hébergeur qui endort le
// processus après la réponse, c'est cette attente qui le garde éveillé jusqu'au bout. Un tour figé par un tel sommeil
// est abandonné passé sa limite, et ses tâches repartent quand leur verrou expire.
export function executerTaches(dureeMaxMs = 25_000): Promise<Bilan> {
  const t = g.__tachesTour;
  if (t && Date.now() < t.limite) {
    g.__tachesEncore = true;
    // Arrivé trop tard pour que ce tour-là le voie : un autre suit.
    return t.fin.then((b) => (g.__tachesEncore ? executerTaches(dureeMaxMs) : b));
  }
  const tour = { fin: faireTour(dureeMaxMs), limite: Date.now() + dureeMaxMs + 30_000 };
  g.__tachesTour = tour;
  const finir = () => { if (g.__tachesTour === tour) g.__tachesTour = undefined; };
  tour.fin.then(finir, finir);
  return tour.fin;
}

async function faireTour(dureeMaxMs: number): Promise<Bilan> {
  const debut = Date.now();
  let faites = 0, echecs = 0;
  do {
    g.__tachesEncore = false;
    for (;;) {
      if (Date.now() - debut > dureeMaxMs) return { faites, echecs };
      const lot = await q<{ id: number; kind: string; payload: Record<string, unknown>; attempts: number; verrou: string }>(
        `update jobs set locked_until = now() + interval '5 minutes', attempts = attempts + 1
         where id in (select id from jobs where done_at is null and run_at <= now() and (locked_until is null or locked_until < now())
                      order by run_at, id limit 10 for update skip locked)
         returning id, kind, payload, attempts, locked_until::text as verrou`);
      if (lot.length === 0) break;
      for (const t of lot) {
        try {
          const [mod, nom] = t.kind.split('.');
          const charge = MODULES[mod];
          const f = charge ? (await charge()).taches[nom] : undefined;
          if (!f) throw Object.assign(new Error(`no handler for ${t.kind}`), { definitif: true });
          await f(t.payload ?? {});
          await q(`update jobs set done_at = now(), error = null, locked_until = null where id = $1 and locked_until = $2::timestamptz`, [t.id, t.verrou]);
          faites++;
        } catch (e) {
          echecs++;
          const msg = ((e as Error).message || 'error').slice(0, 500);
          const fin = (e as { definitif?: boolean }).definitif || t.attempts > REPRISES_S.length;
          if (fin) await q(`update jobs set done_at = now(), error = $2, locked_until = null where id = $1 and locked_until = $3::timestamptz`, [t.id, msg, t.verrou]);
          else await q(`update jobs set run_at = now() + make_interval(secs => $2), error = $3, locked_until = null where id = $1 and locked_until = $4::timestamptz`,
            [t.id, REPRISES_S[t.attempts - 1], msg, t.verrou]);
          console.error(`[taches] ${t.kind} #${t.id}: ${msg}`);
        }
      }
    }
  } while (g.__tachesEncore);
  if (Math.random() < 0.05) await q(`delete from jobs where done_at < now() - interval '14 days'`);
  return { faites, echecs };
}
