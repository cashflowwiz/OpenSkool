// Les séquences d'e-mails et de SMS : un contact inscrit reçoit les étapes l'une après l'autre, chacune comptée depuis la
// précédente. Une tâche par contact et par étape (messages.sequence_avancer), qui connaît la date pour laquelle elle a été
// posée : si l'étape a été déplacée entre-temps, la vieille tâche ne fait rien.
// Les règles d'ordre et de date sont dans etapes.ts.
import 'server-only';
import { q, one } from '../../db';
import { fuseau } from '../../config';
import { contactParId, type Contact } from '../contacts';
import { emettre } from '../evenements';
import { annuler, planifier } from '../taches';
import { creneau, etapesPassees, prochaineEtape, TOUS_LES_JOURS, type Etape } from './etapes';
import { adressePostalePosee, envoyerEmailAuContact } from './envoi';
import { estUuid } from './liens';

const COLONNES_ETAPE = `id, sequence_id, position, channel, delay_minutes, send_time, days, subject, preview, body_md, active, created_at`;
export interface EtapeSequence extends Etape { sequence_id: string }
interface Inscription {
  sequence_id: string; contact_id: string; status: 'active' | 'completed' | 'stopped'; done_steps: string[] | null; next_step_id: string | null;
  next_at: string | null; base_at: string | null; enrolled_at: string; completed_at: string | null;
}
export interface Sequence { id: string; name: string; archived_at: string | null; stop_on_purchase: boolean; stop_offers: string[]; created_at: string }

export async function lireSequence(id: unknown): Promise<Sequence | null> {
  if (!estUuid(id)) return null;
  const s = await one<Sequence>(`select id, name, archived_at, stop_on_purchase, stop_offers, created_at from sequences where id = $1 and archived_at is null`, [id]);
  return s ? { ...s, stop_offers: s.stop_offers ?? [] } : null;
}
export async function etapesDe(sequenceId: string): Promise<EtapeSequence[]> {
  const r = await q<EtapeSequence>(`select ${COLONNES_ETAPE} from sequence_steps where sequence_id = $1 order by position, id`, [sequenceId]);
  return r.map(normaliser);
}
export async function lireEtape(id: unknown): Promise<EtapeSequence | null> {
  if (!estUuid(id)) return null;
  const e = await one<EtapeSequence>(`select ${COLONNES_ETAPE} from sequence_steps where id = $1`, [id]);
  return e ? normaliser(e) : null;
}
const normaliser = (e: EtapeSequence): EtapeSequence => ({ ...e, position: Number(e.position), delay_minutes: Number(e.delay_minutes), days: (e.days ?? TOUS_LES_JOURS).map(Number) });

const lireInscription = (s: string, c: string) => one<Inscription>(`select * from sequence_enrollments where sequence_id = $1 and contact_id = $2`, [s, c]);

/** Les séquences qu'on peut choisir dans un formulaire (inscription, offre, automatisation). */
export async function sequencesAuChoix(): Promise<{ id: string; name: string }[]> {
  return q<{ id: string; name: string }>(`select id, name from sequences where archived_at is null order by lower(name)`);
}

// Un contact peut-il recevoir quelque chose de cette séquence ? Un désinscrit des e-mails n'entre que dans une séquence
// faite de SMS, s'il les a acceptés.
function concerne(c: Contact, etapes: Etape[]): boolean {
  if (!c.email || ['active', 'unconfirmed'].includes(c.email_status)) return true;
  return etapes.length > 0 && etapes.every((e) => e.channel === 'sms') && c.sms_status === 'opted_in';
}

/**
 * Inscrit un contact à une séquence (sans effet s'il y est déjà, ou s'il l'a déjà finie). Renvoie true s'il vient d'y
 * entrer. Un contact qui en était sorti la reprend où il en était, sans recevoir deux fois le même message.
 */
export async function inscrireSequence(contactId: string, sequenceId: string): Promise<boolean> {
  const s = await lireSequence(sequenceId);
  const c = estUuid(contactId) ? await contactParId(contactId) : null;
  if (!s || !c || !concerne(c, await etapesDe(s.id))) return false;
  const entre = await one(
    `insert into sequence_enrollments (sequence_id, contact_id, base_at) values ($1, $2, now())
     on conflict (sequence_id, contact_id) do update set status = 'active', base_at = now(), next_at = null, next_step_id = null where sequence_enrollments.status = 'stopped'
     returning contact_id`, [s.id, c.id]);
  if (!entre) {
    // Une inscription interrompue avant d'avoir sa première date la reçoit ici.
    const i = await lireInscription(s.id, c.id);
    if (i && sansSuite(i)) await fixerSuite(s.id, c.id);
    return false;
  }
  await fixerSuite(s.id, c.id);
  await emettre(c.id, 'sequence.enrolled', { sequence_id: s.id });
  return true;
}

/** Sort un contact d'une séquence. */
export async function sortirSequence(contactId: string, sequenceId: string): Promise<void> {
  if (!estUuid(contactId) || !estUuid(sequenceId)) return;
  await q(`update sequence_enrollments set status = 'stopped', next_at = null, next_step_id = null where contact_id = $1 and sequence_id = $2 and status = 'active'`, [contactId, sequenceId]);
}
export async function sortirDeToutes(contactId: string): Promise<void> {
  await q(`update sequence_enrollments set status = 'stopped', next_at = null, next_step_id = null where contact_id = $1 and status = 'active'`, [contactId]);
}
// Un achat arrête les séquences qui le demandent : pour les offres choisies, ou pour n'importe quel achat.
export async function arreterALAchat(contactId: string, offerId: unknown): Promise<void> {
  await q(`update sequence_enrollments e set status = 'stopped', next_at = null, next_step_id = null from sequences s
           where s.id = e.sequence_id and e.contact_id = $1 and e.status = 'active' and s.stop_on_purchase and (cardinality(s.stop_offers) = 0 or $2::uuid = any(s.stop_offers))`,
    [contactId, estUuid(offerId) ? offerId : null]);
}

const sansSuite = (i: Inscription) => i.status === 'active' && !i.next_at && !i.next_step_id;
const cleTache = (s: string, c: string, ms: number) => `seq:${s}:${c}:${ms}`;

const poserTache = (s: string, c: string, t: Date) => planifier('messages.sequence_avancer', { s, c, at: t.getTime() }, t, cleTache(s, c, t.getTime()));

// Pose la date `t` et sa tâche.
async function poser(i: Inscription, etapeId: string | null, t: Date): Promise<void> {
  const ok = await one(`update sequence_enrollments set next_at = $3, next_step_id = $4 where sequence_id = $1 and contact_id = $2 and status = 'active' returning contact_id`,
    [i.sequence_id, i.contact_id, t.toISOString(), etapeId]);
  if (!ok) return;
  const avant = i.next_at ? new Date(i.next_at).getTime() : null;
  if (avant !== null && avant !== t.getTime() && avant > Date.now()) await annuler(cleTache(i.sequence_id, i.contact_id, avant));
  await poserTache(i.sequence_id, i.contact_id, t);
}

async function finir(i: Inscription): Promise<void> {
  const r = await one<{ neuf: boolean }>(
    `update sequence_enrollments e set status = 'completed', next_at = null, next_step_id = null, completed_at = case when cardinality(e.done_steps) > 0 then coalesce(e.completed_at, now()) end
     from (select completed_at from sequence_enrollments where sequence_id = $1 and contact_id = $2) avant
     where e.sequence_id = $1 and e.contact_id = $2 and e.status = 'active' returning avant.completed_at is null as neuf`, [i.sequence_id, i.contact_id]);
  // Une séquence encore vide n'est pas « finie », et une étape ajoutée après coup ne la finit pas deux fois.
  if (r?.neuf && (i.done_steps ?? []).length) await emettre(i.contact_id, 'sequence.completed', { sequence_id: i.sequence_id });
}

// Calcule l'étape suivante d'un contact et sa date, et pose la tâche. Plus rien à recevoir : la séquence est finie.
async function fixerSuite(sequenceId: string, contactId: string, opts: { garder?: boolean } = {}): Promise<void> {
  const i = await lireInscription(sequenceId, contactId);
  if (!i || i.status !== 'active') return;
  const suivante = prochaineEtape(await etapesDe(sequenceId), i.done_steps ?? [], new Date(i.enrolled_at));
  if (!suivante) { if (!opts.garder) await finir(i); return; }
  const t = creneau(new Date(i.base_at ?? i.enrolled_at), suivante, fuseau(), new Date());
  if (i.next_at && suivante.id === i.next_step_id && new Date(i.next_at).getTime() === t.getTime()) return;
  await poser(i, suivante.id, t);
}

const RETARD_MS = 6 * 3600e3;

// La tâche : envoyer l'étape due à ce contact, puis poser la suivante.
export async function avancerSequence(sequenceId: string, contactId: string, at: number): Promise<void> {
  const i = await lireInscription(sequenceId, contactId);
  if (!i || i.status !== 'active') return;
  // Une tâche reprise après un arrêt du serveur : la date suivante manque, ou sa tâche n'a pas été posée.
  if (sansSuite(i)) return fixerSuite(sequenceId, contactId);
  if (!i.next_at) return;
  if (new Date(i.next_at).getTime() !== at) { await poserTache(sequenceId, contactId, new Date(i.next_at)); return; }
  const s = await lireSequence(sequenceId), c = await contactParId(contactId);
  if (!s || !c) return sortirSequence(contactId, sequenceId);
  const etapes = await etapesDe(sequenceId);
  const e = prochaineEtape(etapes, i.done_steps ?? [], new Date(i.enrolled_at));
  if (!e) return finir(i);

  const maintenant = new Date();
  // L'étape prévue a été coupée ou supprimée, ou le serveur est resté longtemps arrêté : l'étape part à son propre créneau.
  const autre = e.id !== i.next_step_id, tard = maintenant.getTime() - at > RETARD_MS && (e.send_time || e.days.length < 7);
  if (autre || tard) {
    const t = creneau(new Date(i.base_at ?? i.enrolled_at), e, fuseau(), maintenant);
    if (t.getTime() > maintenant.getTime() + 1000) return poser(i, e.id, t);
  }

  if (e.channel === 'email' && c.email) {
    if (c.email_status === 'unconfirmed') {
      // La suite attend la confirmation de l'adresse (reprendreApresConfirmation).
      await q(`update sequence_enrollments set next_at = null, next_step_id = $3 where sequence_id = $1 and contact_id = $2 and status = 'active'`, [sequenceId, contactId, e.id]);
      if ((await contactParId(contactId))?.email_status === 'active') await reprendreApresConfirmation(contactId);
      return;
    }
    if (c.email_status !== 'active') return sortirSequence(contactId, sequenceId);
    if (!(await adressePostalePosee())) return poser(i, e.id, new Date(Date.now() + 3600e3));
  }

  const cle = `seq:${e.id}:${contactId}`;
  let envoye: boolean;
  if (e.channel === 'sms') {
    const { attenteSms, envoyerSmsAuContact } = await import('../sms/envoi');
    const ouverture = await attenteSms(c);
    if (ouverture) return poser(i, e.id, ouverture);
    envoye = (await envoyerSmsAuContact(contactId, { body: e.body_md, kind: 'sequence', ref_id: e.id, cle })).statut === 'sent';
  } else {
    envoye = (await envoyerEmailAuContact(contactId, { subject: e.subject, preview: e.preview, body_md: e.body_md, kind: 'sequence', ref_id: e.id, cle })).statut === 'sent';
  }

  // Passée, qu'elle soit partie ou non (pas d'accord SMS, pas d'adresse) : le rythme de la séquence est gardé.
  const suite = await one(
    `update sequence_enrollments set done_steps = $4::uuid[], base_at = now(), last_sent_at = case when $5 then now() else last_sent_at end, next_at = null, next_step_id = null, next_position = $6
     where sequence_id = $1 and contact_id = $2 and status = 'active' and next_at = $3 returning contact_id`,
    [sequenceId, contactId, new Date(at).toISOString(), etapesPassees(etapes, i.done_steps ?? [], e.id), envoye, e.position + 1]);
  if (suite) await fixerSuite(sequenceId, contactId);
}

// L'adresse vient d'être confirmée : les étapes qui l'attendaient partent.
export async function reprendreApresConfirmation(contactId: string): Promise<void> {
  const rows = await q<{ sequence_id: string }>(`update sequence_enrollments set base_at = now() where contact_id = $1 and status = 'active' and next_at is null returning sequence_id`, [contactId]);
  for (const r of rows) {
    const i = await lireInscription(r.sequence_id, contactId);
    if (i?.next_step_id) await poser(i, i.next_step_id, new Date());
    else await fixerSuite(r.sequence_id, contactId);
  }
}

// Après un changement d'ordre, de délai, ou une étape allumée : chaque contact en cours reçoit sa nouvelle date. Une étape
// coupée ou supprimée ne demande rien : à la date prévue, le contact passe à la suivante.
export async function replanifierSequence(sequenceId: string): Promise<void> {
  for (let dernier = '00000000-0000-0000-0000-000000000000'; ;) {
    const lot = await q<{ contact_id: string }>(
      `select contact_id from sequence_enrollments where sequence_id = $1 and status = 'active' and next_at is not null and contact_id > $2 order by contact_id limit 500`, [sequenceId, dernier]);
    for (const x of lot) await fixerSuite(sequenceId, x.contact_id, { garder: true });
    if (lot.length < 500) return;
    dernier = lot[lot.length - 1].contact_id;
  }
}

// Les contacts qui ont fini la séquence et à qui il reste une étape ajoutée depuis.
const A_RELANCER = `e.status = 'completed' and exists (select 1 from sequence_steps s where s.sequence_id = e.sequence_id and s.active and not (s.id = any(e.done_steps))
   and (s.created_at <= e.enrolled_at or s.position > coalesce((select max(d.position) from sequence_steps d where d.sequence_id = e.sequence_id and d.id = any(e.done_steps)), -1)))`;

export async function aRelancer(sequenceId: string): Promise<number> {
  return Number((await one<{ n: number }>(`select count(*)::int as n from sequence_enrollments e where e.sequence_id = $1 and ${A_RELANCER}`, [sequenceId]))!.n);
}
// Seulement sur demande claire du créateur : les étapes ajoutées partent aussi à ceux qui avaient fini.
export async function relancerTermines(sequenceId: string): Promise<void> {
  const interrompus = await q<{ contact_id: string }>(`select contact_id from sequence_enrollments where sequence_id = $1 and status = 'active' and next_at is null and next_step_id is null`, [sequenceId]);
  for (const x of interrompus) await fixerSuite(sequenceId, x.contact_id);
  for (;;) {
    const lot = await q<{ contact_id: string }>(`update sequence_enrollments u set status = 'active', next_at = null
      where u.sequence_id = $1 and u.contact_id in (select e.contact_id from sequence_enrollments e where e.sequence_id = $1 and ${A_RELANCER} limit 200) returning u.contact_id`, [sequenceId]);
    for (const x of lot) await fixerSuite(sequenceId, x.contact_id);
    if (!lot.length) return;
  }
}
