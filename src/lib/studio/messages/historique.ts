// L'historique des messages envoyés, avec leur état : pour tous les e-mails, ou pour un seul envoi.
import 'server-only';
import { q, one } from '../../db';

export interface Envoi {
  id: string; contact_id: string | null; first_name: string | null; last_name: string | null; email: string | null; phone: string | null;
  subject: string | null; body: string | null; kind: string; status: string; error: string | null; opened_at: string | null; clicked_at: string | null; unsubscribed_at: string | null;
  at: string; hold_until: string | null; retry_at: string | null;
}
export const ETATS = ['sent', 'opened', 'clicked', 'waiting', 'failed'] as const;
const FILTRES: Record<string, string> = {
  sent: `m.status in ('sent','delivered')`, opened: `m.opened_at is not null`, clicked: `m.clicked_at is not null`, waiting: `(m.status = 'queued' or m.retry_at is not null)`,
  failed: `m.status in ('failed','skipped') and m.retry_at is null`,
};

export async function historique(f: { canal: 'email' | 'sms'; refId?: string; etat?: string; texte?: string; limite: number; decalage: number }): Promise<{ lignes: Envoi[]; total: number }> {
  const args: unknown[] = [f.canal], ou = [`m.channel = $1`];
  if (f.refId) { args.push(f.refId); ou.push(`m.ref_id = $${args.length}`); }
  if (f.etat && Object.prototype.hasOwnProperty.call(FILTRES, f.etat)) ou.push(FILTRES[f.etat]);
  const texte = f.texte?.trim().slice(0, 120);
  if (texte) {
    args.push(`%${texte.replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
    const n = `$${args.length}`;
    ou.push(`(c.email ilike ${n} or c.phone ilike ${n} or m.subject ilike ${n} or concat_ws(' ', c.first_name, c.last_name) ilike ${n})`);
  }
  const de = `from messages_out m left join contacts c on c.id = m.contact_id where ${ou.join(' and ')}`;
  const total = Number((await one<{ n: number }>(`select count(*)::int as n ${de}`, args))!.n);
  const lignes = await q<Envoi>(
    `select m.id, m.contact_id, c.first_name, c.last_name, c.email, c.phone, m.subject, m.body, m.kind, m.status, m.error, m.opened_at, m.clicked_at, m.unsubscribed_at, m.hold_until, m.retry_at,
       coalesce(m.sent_at, m.created_at) as at ${de} order by coalesce(m.sent_at, m.created_at) desc, m.id limit $${args.length + 1} offset $${args.length + 2}`, [...args, f.limite, f.decalage]);
  return { lignes, total };
}
