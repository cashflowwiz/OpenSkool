// L'écriture des séquences : les créer, les régler, ajouter, ranger, couper et supprimer leurs étapes. Ce qui change la
// suite d'un contact (ordre, délai, étape allumée) recalcule les dates en arrière-plan (messages.sequence_replanifier).
import 'server-only';
import { q, one, tx } from '../../db';
import { planifier } from '../taches';
import { aRelancer, type EtapeSequence, type Sequence } from './sequences';
import { estUuid } from './liens';
import type { RegleEnvoi } from './etapes';

export interface ResumeSequence extends Sequence { etapes: number; allumees: number; actifs: number; finis: number; envoyes: number; ouverts: number; clics: number }

export async function listerSequences(): Promise<ResumeSequence[]> {
  return q<ResumeSequence>(
    `select s.*, (select count(*) from sequence_steps e where e.sequence_id = s.id)::int as etapes,
       (select count(*) from sequence_steps e where e.sequence_id = s.id and e.active)::int as allumees,
       (select count(*) from sequence_enrollments i where i.sequence_id = s.id and i.status = 'active')::int as actifs,
       (select count(*) from sequence_enrollments i where i.sequence_id = s.id and i.status = 'completed' and cardinality(i.done_steps) > 0)::int as finis,
       coalesce(m.envoyes, 0)::int as envoyes, coalesce(m.ouverts, 0)::int as ouverts, coalesce(m.clics, 0)::int as clics
     from sequences s
     left join lateral (select count(*) filter (where o.status in ('sent','delivered')) as envoyes, count(o.opened_at) as ouverts, count(o.clicked_at) as clics
       from messages_out o join sequence_steps e on e.id = o.ref_id where e.sequence_id = s.id and o.channel = 'email') m on true
     where s.archived_at is null order by s.created_at desc limit 300`);
}

export async function creerSequence(nom: string): Promise<string> {
  return (await one<{ id: string }>(`insert into sequences (name) values ($1) returning id`, [nom]))!.id;
}
export async function reglerSequence(id: string, r: { name: string; stop_on_purchase: boolean; stop_offers: string[] }): Promise<void> {
  // Une offre supprimée ou inventée n'entre pas : sans offre, l'arrêt vaudrait pour tous les achats.
  await q(`update sequences set name = $2, stop_on_purchase = $3, stop_offers = array(select o.id from offers o where o.id = any($4::uuid[])) where id = $1`, [id, r.name, r.stop_on_purchase, r.stop_offers.filter(estUuid)]);
}
// Une séquence supprimée n'envoie plus rien ; ses chiffres et l'historique des messages restent.
export async function supprimerSequence(id: string): Promise<void> {
  await q(`update sequences set archived_at = now() where id = $1 and archived_at is null`, [id]);
  await q(`update sequence_enrollments set status = 'stopped', next_at = null, next_step_id = null where sequence_id = $1 and status = 'active'`, [id]);
}

const replanifier = (sequenceId: string) => planifier('messages.sequence_replanifier', { sequence_id: sequenceId }, new Date());
export const relancer = (sequenceId: string) => planifier('messages.sequence_relancer', { sequence_id: sequenceId }, new Date());
export { aRelancer };

// Une étape naît éteinte, en fin de séquence, un jour après la précédente : rien ne part pendant qu'on l'écrit.
export async function ajouterEtape(sequenceId: string, canal: 'email' | 'sms'): Promise<string> {
  return (await one<{ id: string }>(
    `insert into sequence_steps (sequence_id, position, channel, delay_minutes, active)
     select $1, coalesce(max(position) + 1, 0), $2, case when count(*) = 0 then 0 else 1440 end, false from sequence_steps where sequence_id = $1 returning id`, [sequenceId, canal]))!.id;
}

export interface ContenuEtape extends RegleEnvoi { subject: string; preview: string; body_md: string }
export async function ecrireEtape(avant: EtapeSequence, e: ContenuEtape, active: boolean): Promise<void> {
  await q(`update sequence_steps set subject = $2, preview = $3, body_md = $4, delay_minutes = $5, send_time = $6, days = $7::int[], active = $8 where id = $1`,
    [avant.id, e.subject, e.preview, e.body_md, e.delay_minutes, e.send_time, e.days, active]);
  const regle = (x: RegleEnvoi) => `${x.delay_minutes}|${x.send_time ?? ''}|${[...x.days].sort().join()}`;
  if (active && (!avant.active || regle(avant) !== regle(e))) await replanifier(avant.sequence_id);
}

export const incomplete = (e: { channel: string; subject: string; body_md: string }): string | null =>
  e.channel === 'email' && !e.subject.trim() ? 'Write a subject before turning it on.' : !e.body_md.trim() ? 'Write the message before turning it on.' : null;

export async function basculerEtape(e: EtapeSequence): Promise<void> {
  await q(`update sequence_steps set active = not active where id = $1`, [e.id]);
  if (!e.active) await replanifier(e.sequence_id);
}

export async function deplacerEtape(e: EtapeSequence, sens: -1 | 1): Promise<void> {
  await tx(async (t) => {
    const ids = (await t<{ id: string }>(`select id from sequence_steps where sequence_id = $1 order by position, id for update`, [e.sequence_id])).map((x) => x.id);
    const i = ids.indexOf(e.id), j = i + sens;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await t(`update sequence_steps s set position = x.rang - 1 from unnest($1::uuid[]) with ordinality as x(id, rang) where s.id = x.id`, [ids]);
  });
  await replanifier(e.sequence_id);
}

export async function supprimerEtape(e: EtapeSequence): Promise<void> {
  await q(`delete from sequence_steps where id = $1`, [e.id]);
}

export interface Inscrit { contact_id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; status: string; enrolled_at: string; next_at: string | null; etape: string | null; email_status: string; passees: number }
export async function inscrits(sequenceId: string, limite: number, decalage: number): Promise<{ lignes: Inscrit[]; total: number }> {
  const total = Number((await one<{ n: number }>(`select count(*)::int as n from sequence_enrollments i join contacts c on c.id = i.contact_id where i.sequence_id = $1 and c.deleted_at is null`, [sequenceId]))!.n);
  const lignes = await q<Inscrit>(
    `select i.contact_id, c.first_name, c.last_name, c.email, c.phone, c.email_status, i.status, i.enrolled_at, i.next_at, cardinality(i.done_steps)::int as passees,
       coalesce(nullif(e.subject, ''), left(e.body_md, 60)) as etape
     from sequence_enrollments i join contacts c on c.id = i.contact_id left join sequence_steps e on e.id = i.next_step_id
     where i.sequence_id = $1 and c.deleted_at is null order by i.enrolled_at desc, i.contact_id limit $2 offset $3`, [sequenceId, limite, decalage]);
  return { lignes, total };
}
