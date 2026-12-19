// Les webhooks sortants : une adresse reçoit les événements choisis, signés, avec des reprises en cas d'échec.
//
// La signature suit la convention ouverte « Standard Webhooks », pour laquelle des bibliothèques existent dans la
// plupart des langages : en-têtes webhook-id, webhook-timestamp (secondes) et webhook-signature (« v1,<base64> »),
// HMAC-SHA256 de « id.timestamp.corps » avec les octets du secret (après « whsec_ », en base64). L'horodatage signé
// permet à celui qui reçoit de refuser un vieil envoi rejoué ; webhook-id reste le même d'une reprise à l'autre.
import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import { q, one } from '../../db';
import { chiffrer, dechiffrer } from '../../reglages';
import { EVENEMENTS, estTypeEvenement, lireEvenement, type Evenement, type TypeEvenement } from '../evenements';
import { planifier } from '../taches';
import { appelerAdresse, AppelRefuse, type Reponse } from './appel';
import { lireAdresse } from './adresse';
import { contactPourEnvoi } from './contenu';

/** Le premier envoi, puis les cinq reprises de l'exécutant des tâches (1 min, 5 min, 30 min, 2 h, 12 h). */
export const ESSAIS_MAX = 6;
const GARDE_JOURS = 30;
const WEBHOOKS_MAX = 20;

export interface Webhook { id: string; url: string; events: TypeEvenement[]; active: boolean; created_at: string }
export interface Livraison { id: string; webhook_id: string; type: string; status: 'pending' | 'retrying' | 'delivered' | 'failed'; attempts: number; http_status: number | null; error: string | null; created_at: string; last_at: string | null }

export const nouveauSecret = (): string => `whsec_${randomBytes(32).toString('base64')}`;

export function signer(secret: string, id: string, horodatage: number, corps: string): string {
  const cle = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  return `v1,${createHmac('sha256', cle).update(`${id}.${horodatage}.${corps}`, 'utf8').digest('base64')}`;
}

// ── Régler ──────────────────────────────────────────────────────────────────────────────────────────────────
function lireEvenements(v: unknown): TypeEvenement[] {
  const l = Array.isArray(v) ? [...new Set(v.filter(estTypeEvenement))] : [];
  return (Object.keys(EVENEMENTS) as TypeEvenement[]).filter((t) => l.includes(t));
}

export async function creerWebhook(url: unknown, evenements: unknown): Promise<{ id: string; secret: string } | { erreur: string }> {
  const a = lireAdresse(url);
  if ('erreur' in a) return a;
  const evs = lireEvenements(evenements);
  if (!evs.length) return { erreur: 'Choose at least one event.' };
  if (Number((await one<{ n: number }>(`select count(*)::int as n from webhooks`))!.n) >= WEBHOOKS_MAX) return { erreur: `You can have ${WEBHOOKS_MAX} webhooks at most.` };
  const secret = nouveauSecret();
  const r = await one<{ id: string }>(`insert into webhooks (url, events, secret_chiffre) values ($1, $2, $3) returning id`, [a.url, evs, chiffrer(secret)]);
  return { id: r!.id, secret };
}

export async function modifierWebhook(id: string, url: unknown, evenements: unknown): Promise<{ erreur?: string }> {
  const a = lireAdresse(url);
  if ('erreur' in a) return a;
  const evs = lireEvenements(evenements);
  if (!evs.length) return { erreur: 'Choose at least one event.' };
  const r = await q(`update webhooks set url = $2, events = $3 where id = $1 returning id`, [id, a.url, evs]);
  return r.length ? {} : { erreur: 'This webhook no longer exists.' };
}

export async function changerSecret(id: string): Promise<string | null> {
  const secret = nouveauSecret();
  const r = await q(`update webhooks set secret_chiffre = $2 where id = $1 returning id`, [id, chiffrer(secret)]);
  return r.length ? secret : null;
}
export const allumerWebhook = (id: string, active: boolean) => q(`update webhooks set active = $2 where id = $1`, [id, active]);
export const supprimerWebhook = (id: string) => q(`delete from webhooks where id = $1`, [id]);

export async function listeWebhooks(): Promise<(Webhook & { livraisons: Livraison[] })[]> {
  const ws = await q<Webhook>(`select id, url, events, active, created_at from webhooks order by created_at`);
  const ls = await q<Livraison>(
    `select * from (select d.id, d.webhook_id, d.type, d.status, d.attempts, d.http_status, d.error, d.created_at, d.last_at,
       row_number() over (partition by d.webhook_id order by d.created_at desc, d.id) as rang from webhook_deliveries d) x where rang <= 10 order by rang`);
  return ws.map((w) => ({ ...w, livraisons: ls.filter((l) => l.webhook_id === w.id) }));
}

// ── Envoyer ─────────────────────────────────────────────────────────────────────────────────────────────────
// Chaque webhook allumé qui a choisi cet événement le reçoit une fois, même si l'événement est rejoué.
export async function diffuser(e: Evenement): Promise<void> {
  const ws = await q<{ id: string }>(`select id from webhooks where active and $1 = any(events)`, [e.type]);
  for (const w of ws) {
    await q(`insert into webhook_deliveries (webhook_id, event_id, type) values ($1, $2, $3) on conflict do nothing`, [w.id, e.id, e.type]);
    const l = await one<{ id: string }>(`select id from webhook_deliveries where webhook_id = $1 and event_id = $2 and status = 'pending' and attempts = 0`, [w.id, e.id]);
    if (l) await planifier('webhooks.livrer', { livraison: l.id }, new Date(), `webhook:${l.id}`);
  }
  if (ws.length && Math.random() < 0.02) await q(`delete from webhook_deliveries where created_at < now() - make_interval(days => $1)`, [GARDE_JOURS]);
}

type Appel = (url: string, corps: string, entetes: Record<string, string>) => Promise<Reponse>;

async function poster(w: { url: string; secret_chiffre: string }, id: string, corps: string, appel: Appel): Promise<Reponse> {
  const secret = dechiffrer(w.secret_chiffre);
  if (!secret) throw new AppelRefuse('The signing secret can’t be read. Create a new one.');
  const horodatage = Math.floor(Date.now() / 1000);
  return appel(w.url, corps, { 'webhook-id': id, 'webhook-timestamp': String(horodatage), 'webhook-signature': signer(secret, id, horodatage, corps) });
}

// Une livraison. Un échec lève une erreur : l'exécutant des tâches la reprend plus tard, puis la livraison est abandonnée.
export async function livrer(livraison: string, appel: Appel = appelerAdresse): Promise<void> {
  const l = await one<{ event_id: number; attempts: number; url: string; secret_chiffre: string; active: boolean }>(
    `select d.event_id, d.attempts, w.url, w.secret_chiffre, w.active from webhook_deliveries d join webhooks w on w.id = d.webhook_id
     where d.id = $1 and d.status in ('pending','retrying') and d.event_id is not null`, [livraison]);
  if (!l) return;
  if (!l.active) { await noter(livraison, 'failed', null, 'This webhook was turned off.'); return; }
  const e = await lireEvenement(Number(l.event_id));
  if (!e) { await noter(livraison, 'failed', null, 'This event was erased.'); return; }
  const corps = JSON.stringify({ id: livraison, type: e.type, created_at: new Date(e.at).toISOString(), data: e.data, contact: await contactPourEnvoi(e.contact_id) });
  let statut: number | null = null, erreur: string, definitif = false;
  try {
    const r = await poster(l, livraison, corps, appel);
    statut = r.statut;
    if (statut >= 200 && statut < 300) { await noter(livraison, 'delivered', statut, null); return; }
    erreur = `The server answered ${statut}.`;
  } catch (err) {
    erreur = (err as Error).message;
    definitif = err instanceof AppelRefuse;
  }
  const fini = definitif || Number(l.attempts) + 1 >= ESSAIS_MAX;
  await noter(livraison, fini ? 'failed' : 'retrying', statut, erreur);
  if (!fini) throw new Error(erreur);
}

async function noter(id: string, statut: Livraison['status'], http: number | null, erreur: string | null): Promise<void> {
  await q(`update webhook_deliveries set status = $2, http_status = $3, error = $4, attempts = attempts + 1, last_at = now() where id = $1`, [id, statut, http, erreur?.slice(0, 300) ?? null]);
}

// L'essai : un événement d'exemple, tout de suite, sans reprise. Il se voit dans les livraisons.
export async function essayerWebhook(id: string, appel: Appel = appelerAdresse): Promise<{ ok?: string; erreur?: string }> {
  const w = await one<{ url: string; secret_chiffre: string }>(`select url, secret_chiffre from webhooks where id = $1`, [id]);
  if (!w) return { erreur: 'This webhook no longer exists.' };
  const l = await one<{ id: string }>(`insert into webhook_deliveries (webhook_id, type) values ($1, 'test') returning id`, [id]);
  const corps = JSON.stringify({
    id: l!.id, type: 'test', created_at: new Date().toISOString(), data: { message: 'This is a test.' },
    contact: { id: '00000000-0000-0000-0000-000000000000', email: 'jane@example.com', phone: null, first_name: 'Jane', last_name: 'Doe', fields: {}, tags: ['Lead'], email_status: 'active', sms_status: 'none', source: null, created_at: new Date().toISOString() },
  });
  try {
    const r = await poster(w, l!.id, corps, appel);
    const ok = r.statut >= 200 && r.statut < 300;
    await noter(l!.id, ok ? 'delivered' : 'failed', r.statut, ok ? null : `The server answered ${r.statut}.`);
    return ok ? { ok: `Delivered: the server answered ${r.statut} in ${r.ms} ms.` } : { erreur: `The server answered ${r.statut}. It should answer 200.` };
  } catch (err) {
    await noter(l!.id, 'failed', null, (err as Error).message);
    return { erreur: (err as Error).message };
  }
}
