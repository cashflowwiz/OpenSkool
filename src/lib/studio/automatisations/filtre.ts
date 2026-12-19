// Un événement du journal correspond-il à un déclencheur, à une attente ou à un objectif ?
import 'server-only';
import { one } from '../../db';
import type { Evenement } from '../evenements';
import { estUuid, type CleFiltre, type Declencheur } from './modele';

// L'offre d'un événement : dans ses données, ou par la commande qu'il cite (un paiement ne porte que sale_id).
async function concerneOffre(data: Record<string, unknown>, offre: string): Promise<boolean> {
  if (typeof data.offer_id === 'string') return data.offer_id === offre;
  if (Array.isArray(data.offer_ids)) return data.offer_ids.includes(offre);
  if (!estUuid(data.sale_id)) return false;
  return Boolean(await one(`select 1 from sale_items where sale_id = $1 and offer_id = $2 and status in ('paid','refunded') limit 1`, [data.sale_id, offre]));
}

export async function correspond(d: Declencheur, e: Pick<Evenement, 'type' | 'data'>, passage?: string): Promise<boolean> {
  if (d.type !== e.type) return false;
  const data = e.data ?? {};
  const contient = (v: unknown, x: string) => typeof v === 'string' && v.toLowerCase().includes(x.toLowerCase());
  for (const [cle, voulu] of Object.entries(d.filter) as [CleFiltre, string][]) {
    if (!voulu) continue;
    let ok: boolean;
    switch (cle) {
      case 'offer_id': ok = await concerneOffre(data, voulu); break;
      case 'url': ok = contient(data.url, voulu); break;
      case 'text': ok = contient(data.body, voulu); break;
      case 'field': ok = Array.isArray(data.fields) && data.fields.includes(voulu); break;
      case 'email_step': ok = Boolean(passage) && estUuid(data.message_id)
        && Boolean(await one(`select 1 from automation_run_steps where run_id = $1 and step_id = $2 and result->>'message_id' = $3`, [passage, voulu, data.message_id])); break;
      default: ok = data[cle] === voulu;
    }
    if (!ok) return false;
  }
  return true;
}

export async function unCorrespond(ds: Declencheur[], e: Pick<Evenement, 'type' | 'data'>, passage?: string): Promise<boolean> {
  for (const d of ds) if (await correspond(d, e, passage)) return true;
  return false;
}
