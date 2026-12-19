// Le registre des messages envoyés (messages_out), commun aux e-mails et aux SMS : c'est lui qui garantit qu'un envoi ne
// part qu'une fois.
//
// Un message est d'abord réservé (une ligne par clé), puis pris (claimed_at) juste avant l'appel au service d'envoi, puis
// marqué envoyé ou échoué. Un message pris dont on n'a jamais eu la réponse (serveur arrêté, réponse perdue) est
// peut-être parti : il n'est pas renvoyé. Un message que le service a clairement refusé sans l'envoyer (panne, trop de
// demandes) est repris plus tard.
import 'server-only';
import { q, one } from '../../db';
import type { ResultatEnvoi } from './envoi';

export const ESSAIS_MAX = 5;
const REPRISES_S = [60, 300, 1800, 7200, 43200];
export const repriseDans = (essai: number): number => REPRISES_S[Math.min(Math.max(essai, 0), REPRISES_S.length - 1)] * 1000;
const PERDU = 'Interrupted while sending. Not sent again, to avoid a duplicate.';

export interface Reservation {
  contact_id: string; channel: 'email' | 'sms'; kind: string; ref_id?: string | null; cle?: string | null;
  subject?: string | null; body?: string | null; segments?: number | null;
  /** Pourquoi ce contact ne doit pas le recevoir : le message est noté « non envoyé ». */
  refus?: string | null;
  /** Un SMS qui attend l'ouverture des heures permises. */
  attendre?: Date | null;
}

type Ligne = { id: string; status: string; claimed_at: string | null; hold_until: string | null; retry_at: string | null; error: string | null };
export type Reserve = { id: string; aEnvoyer: true } | { aEnvoyer: false; resultat: ResultatEnvoi };

// Réserve l'envoi et le prend. aEnvoyer : à l'appelant d'appeler le service. Sinon, il a déjà sa réponse.
export async function reserver(r: Reservation): Promise<Reserve> {
  const statut = r.refus ? 'skipped' : 'queued';
  const pris = !r.refus && !r.attendre;
  const neuf = await one<{ id: string }>(
    `insert into messages_out (contact_id, channel, kind, ref_id, subject, body, segments, status, error, cle, hold_until, claimed_at, tries)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $12 then now() end, case when $12 then 1 else 0 end)
     on conflict (cle) do nothing returning id`,
    [r.contact_id, r.channel, r.kind, r.ref_id ?? null, r.subject ?? null, r.body ?? null, r.segments ?? null, statut, r.refus ?? null, r.cle ?? null,
      r.attendre?.toISOString() ?? null, pris]);
  if (neuf) return pris ? { id: neuf.id, aEnvoyer: true } : { aEnvoyer: false, resultat: r.refus ? { statut: 'skipped', messageId: neuf.id, raison: r.refus } : enAttente(neuf.id, r.attendre!) };

  const l = (await one<Ligne>(`select id, status, claimed_at, hold_until, retry_at, error from messages_out where cle = $1`, [r.cle]))!;
  if (l.status === 'sent' || l.status === 'delivered') return { aEnvoyer: false, resultat: { statut: 'sent', messageId: l.id, raison: 'already sent' } };
  if (l.status === 'skipped') {
    // Refusé la première fois (pas encore confirmé, pas d'accord) : le même envoi rejoué plus tard a droit à sa réponse.
    if (r.refus) return { aEnvoyer: false, resultat: { statut: 'skipped', messageId: l.id, raison: r.refus } };
    const repris = await one(`update messages_out set status = 'queued', error = null, subject = $2, body = $3, segments = $4, hold_until = $5,
        claimed_at = case when $6 then now() end, tries = 1 where id = $1 and status = 'skipped' returning id`,
      [l.id, r.subject ?? null, r.body ?? null, r.segments ?? null, r.attendre?.toISOString() ?? null, pris]);
    if (repris) return pris ? { id: l.id, aEnvoyer: true } : { aEnvoyer: false, resultat: enAttente(l.id, r.attendre!) };
  }
  if (l.status === 'queued' && !l.claimed_at && l.hold_until) return { aEnvoyer: false, resultat: enAttente(l.id, new Date(l.hold_until)) };
  if (l.status === 'queued' && l.claimed_at && Date.now() - new Date(l.claimed_at).getTime() > 10 * 60e3) await perdre(`id = $1`, [l.id]);
  return { aEnvoyer: false, resultat: { statut: 'failed', messageId: l.id, raison: l.error ?? 'already being sent' } };
}

const enAttente = (id: string, quand: Date): ResultatEnvoi => ({ statut: 'sent', messageId: id, raison: `waits until ${quand.toISOString()}` });

// Prend une ligne déjà réservée (un lot de newsletter, un SMS qui attendait, une reprise). Faux : quelqu'un l'a prise.
export async function prendre(id: string): Promise<boolean> {
  return Boolean(await one(
    `update messages_out set status = 'queued', claimed_at = now(), hold_until = null, retry_at = null, tries = tries + 1
     where id = $1 and ((status = 'queued' and claimed_at is null) or (status = 'failed' and retry_at is not null)) returning id`, [id]));
}
// Rend une ligne prise au lot, quand le service l'a refusée sans l'envoyer.
export async function rendre(id: string, erreur: string): Promise<void> {
  await q(`update messages_out set claimed_at = null, error = $2 where id = $1 and status = 'queued'`, [id, erreur.slice(0, 500)]);
}

export async function marquerEnvoye(id: string, ref: string | null, plus: { subject?: string; segments?: number | null } = {}): Promise<void> {
  await q(`update messages_out set status = case when status = 'queued' then 'sent' else status end, provider_ref = coalesce(provider_ref, $2), sent_at = coalesce(sent_at, now()),
      error = case when status = 'queued' then null else error end, subject = coalesce($3, subject), segments = coalesce($4, segments) where id = $1`,
    [id, ref, plus.subject ?? null, plus.segments ?? null]);
}
export async function marquerRefuse(id: string, raison: string): Promise<void> {
  await q(`update messages_out set status = 'skipped', error = $2 where id = $1 and status = 'queued'`, [id, raison.slice(0, 500)]);
}
// Un échec. Avec `reprise`, le message repartira : l'appelant planifie la tâche.
export async function marquerEchec(id: string, erreur: string, reprise: Date | null): Promise<void> {
  await q(`update messages_out set status = 'failed', error = $2, retry_at = $3 where id = $1 and status = 'queued'`, [id, erreur.slice(0, 500), reprise?.toISOString() ?? null]);
}
export async function essais(id: string): Promise<number> {
  return Number((await one<{ tries: number }>(`select tries from messages_out where id = $1`, [id]))?.tries ?? 0);
}

// Les messages pris il y a plus de dix minutes sans réponse : peut-être partis, donc jamais renvoyés.
async function perdre(ou: string, args: unknown[]): Promise<void> {
  await q(`update messages_out set status = 'failed', error = '${PERDU}', retry_at = null where status = 'queued' and claimed_at is not null and ${ou}`, args);
}
export const perdreInterrompus = (refId: string): Promise<void> => perdre(`ref_id = $1 and claimed_at < now() - interval '10 minutes'`, [refId]);

// ── Les erreurs d'envoi ─────────────────────────────────────────────────────────────────────────────────────
// - 'refuse' : refusé pour de bon (adresse invalide, contenu refusé) ;
// - 'reprendre' : pas parti, à réessayer (service en panne, débit dépassé, réglage manquant ou clé refusée) ;
// - 'inconnu' : la réponse s'est perdue, le message est peut-être parti : on ne recommence pas.
export type Echec = { sorte: 'refuse' | 'reprendre' | 'inconnu'; message: string; debit: boolean };

const PAS_PARTI = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

export function classer(e: unknown): Echec {
  const x = e as { http?: number; message?: string; name?: string; cause?: { code?: string } };
  const message = x?.message || 'Sending failed';
  if (typeof x?.http === 'number') {
    const http = x.http;
    if (http === 429) return { sorte: 'reprendre', message, debit: true };
    if (http === 408 || http >= 500 || http === 401 || http === 402 || http === 403) return { sorte: 'reprendre', message, debit: false };
    return { sorte: 'refuse', message, debit: false };
  }
  if (x?.name === 'TimeoutError' || x?.name === 'AbortError') return { sorte: 'inconnu', message: 'The sending service did not answer in time.', debit: false };
  if (/fetch failed/i.test(message)) {
    return PAS_PARTI.has(x?.cause?.code ?? '') ? { sorte: 'reprendre', message: 'The sending service could not be reached.', debit: false } : { sorte: 'inconnu', message: 'The connection to the sending service was cut.', debit: false };
  }
  // Une erreur levée avant tout appel : réglage manquant, expéditeur absent.
  return { sorte: 'reprendre', message, debit: false };
}

// Un débit dépassé n'est pas un échec : on attend un peu, quatre fois au plus.
export async function avecPatience<T>(f: () => Promise<T>): Promise<T> {
  for (let k = 0; ; k++) {
    try { return await f(); } catch (e) {
      if (k >= 4 || !classer(e).debit) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * 2 ** k * (0.8 + Math.random() * 0.4)));
    }
  }
}
