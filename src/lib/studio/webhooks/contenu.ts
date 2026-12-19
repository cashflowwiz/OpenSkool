// Le contact tel qu'un autre outil le reçoit (webhooks, étape « Call a URL »).
import 'server-only';
import { contactParId, tagsDuContact } from '../contacts';

export async function contactPourEnvoi(id: string | null): Promise<Record<string, unknown> | null> {
  const c = id ? await contactParId(id) : null;
  if (!c) return null;
  return {
    id: c.id, email: c.email, phone: c.phone, first_name: c.first_name, last_name: c.last_name, fields: c.fields,
    tags: (await tagsDuContact(c.id)).map((t) => t.name), email_status: c.email_status, sms_status: c.sms_status,
    source: c.source, created_at: new Date(c.created_at).toISOString(),
  };
}
