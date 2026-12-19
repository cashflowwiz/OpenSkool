// Le journal des contacts et le bus d'événements du studio.
//
// Tout ce qui arrive à un contact s'écrit ici par emettre() : une ligne dans events (l'historique de la fiche, les
// filtres, les chiffres), puis une tâche « evenement.diffuser » qui le passe à chaque module qui écoute
// (src/lib/studio/ecouteurs.ts : automatisations, webhooks sortants, affiliation, messages). Passer par une tâche
// donne les reprises en cas d'échec, et la requête qui a émis l'événement ne l'attend pas.
import 'server-only';
import { q, one } from '../db';
import { planifier } from './taches';

// Le catalogue des événements, avec ce que porte chacun dans data. C'est le contrat entre les modules :
// les déclencheurs des automatisations, les webhooks sortants et les filtres le lisent.
export const EVENEMENTS = {
  'contact.created': { label: 'Contact created', data: '{ source }' },
  'contact.updated': { label: 'Contact updated', data: '{ fields: string[] }' },
  'tag.added': { label: 'Tag added', data: '{ tag_id, tag }' },
  'tag.removed': { label: 'Tag removed', data: '{ tag_id, tag }' },
  'form.submitted': { label: 'Form submitted', data: '{ funnel_id, step_id, funnel, step }' },
  'page.visited': { label: 'Page visited', data: '{ funnel_id, step_id }' },
  'email.confirmed': { label: 'Email confirmed', data: '{}' },
  'email.unsubscribed': { label: 'Unsubscribed from emails', data: '{ message_id? }' },
  'email.opened': { label: 'Email opened', data: '{ message_id, ref_id, kind }' },
  'email.clicked': { label: 'Link clicked in an email', data: '{ message_id, ref_id, kind, url }' },
  'email.bounced': { label: 'Email bounced', data: '{ message_id }' },
  'sms.opted_in': { label: 'Agreed to receive SMS', data: '{ source }' },
  'sms.opted_out': { label: 'Stopped SMS', data: '{ keyword? }' },
  'sms.received': { label: 'SMS received', data: '{ message_id, body }' },
  'sale.paid': { label: 'Order paid', data: '{ sale_id, funnel_id, amount_cents, currency, offer_ids }' },
  'offer.purchased': { label: 'Offer purchased', data: '{ sale_id, offer_id, price_id, role, amount_cents, currency }' },
  'upsell.accepted': { label: 'Upsell accepted', data: '{ sale_id, step_id, offer_id }' },
  'upsell.declined': { label: 'Upsell declined', data: '{ sale_id, step_id, offer_id }' },
  'charge.succeeded': { label: 'Payment succeeded', data: '{ charge_id, sale_id, amount_cents, currency, kind }' },
  'charge.failed': { label: 'Payment failed', data: '{ charge_id?, sale_id, subscription_id?, failure }' },
  'charge.refunded': { label: 'Payment refunded', data: '{ charge_id, sale_id, amount_cents, currency }' },
  'subscription.started': { label: 'Subscription started', data: '{ subscription_id, offer_id }' },
  'subscription.renewed': { label: 'Subscription renewed', data: '{ subscription_id, offer_id, charge_id }' },
  'subscription.past_due': { label: 'Subscription payment failed', data: '{ subscription_id, offer_id }' },
  'subscription.canceled': { label: 'Subscription canceled', data: '{ subscription_id, offer_id }' },
  'course.access_granted': { label: 'Course access granted', data: '{ course_id, title }' },
  'course.access_revoked': { label: 'Course access removed', data: '{ course_id, title }' },
  'lesson.completed': { label: 'Lesson completed', data: '{ lesson_id, course_id }' },
  'sequence.enrolled': { label: 'Added to a sequence', data: '{ sequence_id }' },
  'sequence.completed': { label: 'Finished a sequence', data: '{ sequence_id }' },
  'automation.entered': { label: 'Entered an automation', data: '{ automation_id }' },
  'affiliate.joined': { label: 'Became an affiliate', data: '{ affiliate_id }' },
  'note.added': { label: 'Note', data: '{ text }' },
} as const;

export type TypeEvenement = keyof typeof EVENEMENTS;

export interface Evenement {
  id: number;
  contact_id: string | null;
  type: TypeEvenement;
  data: Record<string, unknown>;
  at: string;
}

export function estTypeEvenement(t: unknown): t is TypeEvenement {
  return typeof t === 'string' && Object.prototype.hasOwnProperty.call(EVENEMENTS, t);
}

// Écrit l'événement dans le journal et le confie aux modules qui écoutent. `diffuser: false` : seulement le journal
// (une note, un événement rejoué).
export async function emettre(contactId: string | null, type: TypeEvenement, data: Record<string, unknown> = {}, opts: { diffuser?: boolean } = {}): Promise<number> {
  const r = await one<{ id: number }>(`insert into events (contact_id, type, data) values ($1, $2, $3) returning id`,
    [contactId, type, JSON.stringify(data)]);
  const id = Number(r!.id);
  if (contactId) await q(`update contacts set last_activity_at = now() where id = $1`, [contactId]);
  if (opts.diffuser !== false) await planifier('evenement.diffuser', { id });
  return id;
}

export async function lireEvenement(id: number): Promise<Evenement | null> {
  const r = await one<Evenement>(`select id, contact_id, type, data, at from events where id = $1`, [id]);
  return r ? { ...r, id: Number(r.id) } : null;
}

export async function journal(contactId: string, limite = 100): Promise<Evenement[]> {
  const rows = await q<Evenement>(`select id, contact_id, type, data, at from events where contact_id = $1 order by at desc, id desc limit $2`, [contactId, limite]);
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}
