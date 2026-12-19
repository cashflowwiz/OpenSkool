// Le journal d'un contact en phrases : les identifiants portés par les événements deviennent des noms.
import 'server-only';
import { q } from '../../db';
import { EVENEMENTS, type Evenement } from '../evenements';
import { montant } from '../argent';

const TABLES: Record<string, [string, string]> = {
  offer_id: ['offers', 'name'], funnel_id: ['funnels', 'name'], step_id: ['funnel_steps', 'name'],
  sequence_id: ['sequences', 'name'], automation_id: ['automations', 'name'], course_id: ['products', 'title'], lesson_id: ['lessons', 'title'],
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** D'où vient un contact, en clair : le nom du formulaire ou de la page, sinon la façon dont il est entré. */
export const direSource = (s: string): string => ({ import: 'Imported file', manual: 'Added by hand', member: 'Members area', optin: 'Form', checkout: 'Order', sms: 'Incoming SMS' })[s] ?? s;

export interface LigneJournal { id: number; titre: string; detail: string | null; at: string; note: boolean }

export async function decrireJournal(evenements: Evenement[]): Promise<LigneJournal[]> {
  const noms = new Map<string, string>();
  for (const [cle, [table, colonne]] of Object.entries(TABLES)) {
    const ids = [...new Set(evenements.map((e) => e.data?.[cle]).filter((v): v is string => typeof v === 'string' && UUID.test(v)))];
    if (ids.length === 0) continue;
    for (const r of await q<{ id: string; n: string }>(`select id, ${colonne} as n from ${table} where id = any($1::uuid[])`, [ids])) noms.set(r.id, r.n);
  }
  return evenements.map((e) => {
    const d = e.data ?? {};
    const nom = (cle: string) => (typeof d[cle] === 'string' ? noms.get(d[cle] as string) ?? null : null);
    const somme = typeof d.amount_cents === 'number' ? montant(d.amount_cents, String(d.currency ?? 'USD')) : null;
    const detail: (string | null)[] = e.type === 'note.added' ? [String(d.text ?? '')]
      : e.type.startsWith('tag.') ? [String(d.tag ?? '')]
      : e.type === 'contact.created' ? [d.source ? direSource(String(d.source)) : null]
      : e.type === 'contact.updated' ? [Array.isArray(d.fields) ? (d.fields as string[]).map((f) => f.replace(/_/g, ' ')).join(', ') : null]
      : e.type === 'email.clicked' ? [String(d.url ?? '')]
      : e.type === 'sms.received' ? [String(d.body ?? '')]
      : [nom('funnel_id'), nom('step_id'), nom('offer_id'), nom('course_id') ?? (e.type === 'course.access_granted' && typeof d.title === 'string' ? d.title : null), nom('lesson_id'), nom('sequence_id'), nom('automation_id'), somme, typeof d.failure === 'string' ? d.failure : null];
    return { id: e.id, titre: EVENEMENTS[e.type]?.label ?? e.type, detail: detail.filter(Boolean).join(' · ') || null, at: e.at, note: e.type === 'note.added' };
  });
}
