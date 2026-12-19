// Les conditions d'un si/sinon, lues en base au moment où le contact y arrive.
import 'server-only';
import { one } from '../../db';
import type { Contact } from '../contacts';
import type { Condition, EtapeDe } from './modele';

const simple = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim().toLowerCase();

function valeurDuChamp(c: Contact, cle: string): unknown {
  switch (cle) {
    case 'first_name': return c.first_name;
    case 'last_name': return c.last_name;
    case 'email': return c.email;
    case 'phone': return c.phone;
    case 'source': return c.source;
    default: return c.fields?.[cle];
  }
}

// Un e-mail de ce passage a-t-il été ouvert (ou cliqué) ? Un clic vaut ouverture : beaucoup de messageries bloquent
// l'image qui compte les ouvertures.
async function lu(passage: string, genre: 'opened' | 'clicked', etape: string | null): Promise<boolean> {
  return Boolean(await one(
    `select 1 from automation_run_steps s join messages_out m on m.id::text = s.result->>'message_id'
     where s.run_id = $1 and s.type = 'send_email' and ($2::text is null or s.step_id = $2)
       and (m.clicked_at is not null or ($3 and m.opened_at is not null)) limit 1`, [passage, etape, genre === 'opened']));
}
export const emailDejaLu = lu;

async function vraie(x: Condition, c: Contact, passage: string): Promise<boolean> {
  switch (x.type) {
    case 'tag': return Boolean(x.tag_id && await one(`select 1 from contact_tags where contact_id = $1 and tag_id = $2`, [c.id, x.tag_id]));
    case 'field': {
      const v = simple(valeurDuChamp(c, x.field));
      if (x.op === 'set') return v !== '' && v !== 'false';
      const voulu = simple(x.value);
      return x.op === 'contains' ? voulu !== '' && v.includes(voulu) : v === voulu;
    }
    case 'bought': return Boolean((x.any || x.offer_id) && await one(
      `select 1 from sales s join sale_items i on i.sale_id = s.id and i.status = 'paid'
       where s.contact_id = $1 and s.status in ('paid','partially_refunded') and ($2::uuid is null or i.offer_id = $2) limit 1`, [c.id, x.any ? null : x.offer_id]));
    case 'email_status': return c.email_status === x.value;
    case 'sms_status': return c.sms_status === x.value;
    case 'opened': case 'clicked': return lu(passage, x.type, x.email_step);
  }
}

export async function evaluer(e: EtapeDe<'if'>, c: Contact, passage: string): Promise<boolean> {
  if (!e.conditions.length) return false;
  for (const x of e.conditions) {
    const r = (await vraie(x, c, passage)) !== x.not;
    if (e.match === 'any' && r) return true;
    if (e.match === 'all' && !r) return false;
  }
  return e.match === 'all';
}
