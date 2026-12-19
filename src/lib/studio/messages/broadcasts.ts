// Les envois à une liste (e-mails et SMS) : brouillon, programmé, en cours, envoyé.
//
// Au départ, la liste est figée d'un coup : une ligne de messages_out par personne, en attente. Des tâches les envoient
// ensuite par lots ; chaque ligne est prise juste avant de partir, donc un lot interrompu reprend aux lignes que personne
// n'a prises, sans jamais écrire deux fois à la même personne. Si le service d'envoi tombe, les lignes lui sont reprises
// et l'envoi attend.
import 'server-only';
import { q, one, tx } from '../../db';
import { annuler, planifier } from '../taches';
import { contactParId } from '../contacts';
import { contexteEmail, livrerEmail, refusEmail, SANS_ADRESSE } from './envoi';
import { essais, marquerEchec, marquerRefuse, perdreInterrompus, prendre, rendre, repriseDans, type Echec } from './registre';
import { estUuid } from './liens';

export type Canal = 'email' | 'sms';
export interface Broadcast {
  id: string; channel: Canal; subject: string; preview: string; body_md: string; include_tags: string[]; exclude_tags: string[];
  status: 'draft' | 'scheduled' | 'sending' | 'sent'; scheduled_at: string | null; sent_at: string | null; started_at: string | null;
  recipients: number | null; error: string | null; created_at: string;
}

export async function lireBroadcast(id: unknown, canal?: Canal): Promise<Broadcast | null> {
  if (!estUuid(id)) return null;
  const b = await one<Broadcast>(`select * from broadcasts where id = $1`, [id]);
  return b && (!canal || b.channel === canal) ? { ...b, include_tags: b.include_tags ?? [], exclude_tags: b.exclude_tags ?? [] } : null;
}
export async function listerBroadcasts(canal: Canal): Promise<Broadcast[]> {
  return q<Broadcast>(`select * from broadcasts where channel = $1 order by coalesce(sent_at, scheduled_at, created_at) desc limit 200`, [canal]);
}

// ── Les destinataires ───────────────────────────────────────────────────────────────────────────────────────
// Tout le monde, ou ceux qui portent au moins un des tags choisis ; moins ceux qui portent un des tags exclus.
function audience(canal: Canal, inclure: string[], exclure: string[], args: unknown[]): string {
  const c = canal === 'email' ? [`c.email is not null`, `c.email_status = 'active'`] : [`c.phone is not null`, `c.sms_status = 'opted_in'`];
  c.push(`c.deleted_at is null`);
  const tag = `select 1 from contact_tags ct where ct.contact_id = c.id and ct.tag_id = any`;
  if (inclure.length) { args.push(inclure); c.push(`exists (${tag}($${args.length}::uuid[]))`); }
  if (exclure.length) { args.push(exclure); c.push(`not exists (${tag}($${args.length}::uuid[]))`); }
  return c.join(' and ');
}
// Le nombre exact de personnes. Deux fiches au même numéro ne reçoivent qu'un SMS.
export async function compter(canal: Canal, inclure: string[], exclure: string[]): Promise<number> {
  const args: unknown[] = [];
  const ou = audience(canal, inclure.filter(estUuid), exclure.filter(estUuid), args);
  return Number((await one<{ n: number }>(`select count(${canal === 'sms' ? 'distinct c.phone' : '*'})::int as n from contacts c where ${ou}`, args))!.n);
}

// ── Écrire, programmer, annuler ─────────────────────────────────────────────────────────────────────────────
export async function creerBroadcast(canal: Canal): Promise<string> {
  return (await one<{ id: string }>(`insert into broadcasts (channel) values ($1) returning id`, [canal]))!.id;
}
export async function ecrireTexte(id: string, t: { subject: string; preview: string; body_md: string }): Promise<boolean> {
  return Boolean(await one(`update broadcasts set subject = $2, preview = $3, body_md = $4 where id = $1 and status = 'draft' returning id`, [id, t.subject, t.preview, t.body_md]));
}
export async function ecrireDestinataires(id: string, inclure: string[], exclure: string[]): Promise<boolean> {
  return Boolean(await one(`update broadcasts set include_tags = $2::uuid[], exclude_tags = $3::uuid[] where id = $1 and status = 'draft' returning id`, [id, inclure.filter(estUuid), exclure.filter(estUuid)]));
}
export async function dupliquer(id: string): Promise<string | null> {
  const r = await one<{ id: string }>(`insert into broadcasts (channel, subject, preview, body_md, include_tags, exclude_tags)
    select channel, subject, preview, body_md, include_tags, exclude_tags from broadcasts where id = $1 returning id`, [id]);
  return r?.id ?? null;
}
export async function supprimerBrouillon(id: string): Promise<void> {
  await q(`delete from broadcasts where id = $1 and status = 'draft'`, [id]);
}

// Ce qui manque avant de pouvoir envoyer.
export async function manques(b: Broadcast): Promise<string[]> {
  const m: string[] = [];
  if (b.channel === 'email' && !b.subject.trim()) m.push('Write a subject.');
  if (!b.body_md.trim()) m.push('Write your message.');
  if (b.channel === 'email' && !(await contexteEmail()).expediteur.adresse_postale.trim()) m.push(SANS_ADRESSE);
  if (b.channel === 'sms') { const { manqueSms } = await import('../sms/reglages'); const x = await manqueSms(); if (x) m.push(x); }
  return m;
}

const cleDepart = (id: string) => `broadcast:${id}:depart`;

// Envoie à la date donnée (maintenant, ou plus tard). Faux si l'envoi n'est plus un brouillon.
export async function programmer(id: string, quand: Date): Promise<boolean> {
  const ok = await one(`update broadcasts set status = 'scheduled', scheduled_at = $2, error = null where id = $1 and status = 'draft' returning id`, [id, quand.toISOString()]);
  if (!ok) return false;
  await planifier('messages.broadcast_lancer', { id }, quand, cleDepart(id));
  return true;
}
// Un envoi programmé redevient un brouillon. Faux s'il est déjà parti.
export async function deprogrammer(id: string): Promise<boolean> {
  const ok = await one(`update broadcasts set status = 'draft', scheduled_at = null where id = $1 and status = 'scheduled' returning id`, [id]);
  if (ok) await annuler(cleDepart(id));
  return Boolean(ok);
}
// Arrête un envoi en cours : ceux qui n'ont rien reçu ne recevront rien.
export async function arreter(id: string): Promise<void> {
  const ok = await one(`update broadcasts set status = 'sent', sent_at = now(), error = null where id = $1 and status = 'sending' returning id`, [id]);
  if (ok) await q(`delete from messages_out where ref_id = $1 and status = 'queued' and claimed_at is null`, [id]);
}

// ── L'envoi ─────────────────────────────────────────────────────────────────────────────────────────────────
const planifierLot = (id: string, n: number, dans = 0, pause = 0) => planifier('messages.broadcast_lot', { id, n, pause }, new Date(Date.now() + dans), `broadcast:${id}:lot:${n}`);

// La date est venue : figer la liste et lancer le premier lot. Rejouée, la tâche ne fige pas deux fois.
export async function lancer(id: string): Promise<void> {
  const b = await lireBroadcast(id);
  if (!b) return;
  if (b.status === 'scheduled') {
    if (b.scheduled_at && new Date(b.scheduled_at).getTime() > Date.now() + 2000) return;
    const m = await manques(b);
    if (m.length) { await q(`update broadcasts set status = 'draft', scheduled_at = null, error = $2 where id = $1 and status = 'scheduled'`, [id, `Not sent. ${m.join(' ')}`]); return; }
    const args: unknown[] = [id, b.channel, b.subject];
    const ou = audience(b.channel, b.include_tags, b.exclude_tags, args);
    const qui = b.channel === 'sms' ? `select distinct on (c.phone) c.id from contacts c where ${ou} order by c.phone, c.created_at` : `select c.id from contacts c where ${ou}`;
    const fige = await tx(async (t) => {
      const pris = await t(`update broadcasts set status = 'sending', started_at = now(), error = null where id = $1 and status = 'scheduled' returning id`, [id]);
      if (!pris.length) return false;
      await t(`insert into messages_out (contact_id, channel, kind, ref_id, subject, cle)
               select x.id, $2, 'broadcast', $1::uuid, nullif($3, ''), 'broadcast:' || $1::text || ':' || x.id from (${qui}) x on conflict (cle) do nothing`, args);
      await t(`update broadcasts set recipients = (select count(*) from messages_out where ref_id = $1) where id = $1`, [id]);
      return true;
    });
    if (!fige) return;
  } else if (b.status !== 'sending') return;
  await planifierLot(id, 1);
}

const PAR_LOT_MS = 15_000, ENSEMBLE = 5;

export async function envoyerLot(id: string, n: number, pause: number): Promise<void> {
  const b = await lireBroadcast(id);
  if (!b || b.status !== 'sending') return;
  await perdreInterrompus(id);
  const envoyerUn = b.channel === 'email' ? await facteurEmail(b) : await (await import('../sms/envoi')).facteurSms(b);
  const fin = Date.now() + PAR_LOT_MS;
  let pannes = 0, partis = 0, panne = '';

  while (Date.now() < fin) {
    const lot = await q<{ id: string; contact_id: string }>(
      `select id, contact_id from messages_out where ref_id = $1 and status = 'queued' and claimed_at is null and (hold_until is null or hold_until <= now()) order by id limit ${ENSEMBLE * 4}`, [id]);
    if (!lot.length) return terminer(id, n);
    for (let k = 0; k < lot.length; k += ENSEMBLE) {
      if ((await one<{ status: string }>(`select status from broadcasts where id = $1`, [id]))?.status !== 'sending') return;
      const echecs = await Promise.all(lot.slice(k, k + ENSEMBLE).map((x) => envoyerUn(x.id, x.contact_id)));
      for (const e of echecs) { if (e) { pannes++; panne = e.message; } else partis++; }
      // Le service ne prend plus rien : attendre, de plus en plus longtemps, au lieu d'échouer un par un.
      if (pannes >= 3) {
        const p = partis ? 1 : pause + 1;
        await q(`update broadcasts set error = $2 where id = $1`, [id, panne.slice(0, 300)]);
        return planifierLot(id, n + 1, repriseDans(p - 1), p);
      }
    }
  }
  if (partis) await q(`update broadcasts set error = null where id = $1 and error is not null`, [id]);
  await planifierLot(id, n + 1);
}

// Plus rien à envoyer tout de suite : soit des SMS attendent une heure permise, soit l'envoi est fini.
async function terminer(id: string, n: number): Promise<void> {
  const a = await one<{ quand: string | null }>(`select min(hold_until) as quand from messages_out where ref_id = $1 and status = 'queued' and claimed_at is null and hold_until > now()`, [id]);
  if (a?.quand) return planifierLot(id, n + 1, Math.max(1000, new Date(a.quand).getTime() - Date.now()));
  await q(`update broadcasts set status = 'sent', sent_at = now(), error = null where id = $1 and status = 'sending'`, [id]);
}

// Une ligne peut être rendue au lot huit fois (de quoi passer une panne d'une journée) ; après, elle échoue.
const RENDUS_MAX = 8;
export async function rendreOuEchouer(id: string, e: Echec): Promise<Echec> {
  if ((await essais(id)) >= RENDUS_MAX) await marquerEchec(id, e.message, null);
  else await rendre(id, e.message);
  return e;
}

// Envoie une ligne du lot. Rend l'échec seulement quand le service n'a rien pris.
async function facteurEmail(b: Broadcast): Promise<(id: string, contactId: string) => Promise<Echec | null>> {
  const ctx = await contexteEmail();
  const m = { subject: b.subject, preview: b.preview, body_md: b.body_md, kind: 'broadcast' as const, ref_id: b.id };
  return async (id, contactId) => {
    if (!(await prendre(id))) return null;
    const c = await contactParId(contactId);
    const refus = c ? refusEmail(c, 'broadcast') : 'Contact not found';
    if (!c || refus) { await marquerRefuse(id, refus!); return null; }
    const r = await livrerEmail(id, c, m, ctx, { lot: true });
    return r.echec?.sorte === 'reprendre' ? rendreOuEchouer(id, r.echec) : null;
  };
}
