// Le passage en caisse d'un acheteur, retrouvé par un jeton opaque gardé dans un cookie httpOnly : il lie le bon de
// commande aux offres en un clic qui le suivent. La base n'en garde que l'empreinte.
import 'server-only';
import { cookies } from 'next/headers';
import { one } from '../../db';
import { empreinte } from '../../securite';
import { EN_PROD } from '../../config';
import type { IdFournisseur } from './fournisseurs/types';

const COOKIE = EN_PROD ? '__Host-caisse' : 'caisse';

export interface Caisse {
  id: string;
  funnel_id: string | null;
  step_id: string | null;
  contact_id: string;
  sale_id: string;
  provider: IdFournisseur;
  test: boolean;
  customer_ref: string | null;
  payment_method_ref: string | null;
  status: string;
  one_click_until: string | null;
  currency: string;
  email: string;
  statut_vente: string;
}

const LECTURE = `select c.id, c.funnel_id, c.step_id, s.contact_id, c.sale_id, c.provider, c.test, c.customer_ref, c.payment_method_ref,
  c.status, c.one_click_until, s.currency, k.email, s.status as statut_vente
  from checkouts c join sales s on s.id = c.sale_id join contacts k on k.id = s.contact_id`;

export async function caisseParJeton(jeton: string | undefined | null): Promise<Caisse | null> {
  if (!jeton || !/^[A-Za-z0-9_-]{40,60}$/.test(jeton)) return null;
  return one<Caisse>(`${LECTURE} where c.token_hash = $1`, [empreinte(jeton)]);
}
export const caisseParId = (id: string): Promise<Caisse | null> => one<Caisse>(`${LECTURE} where c.id = $1`, [id]);

export async function caisseCourante(): Promise<Caisse | null> {
  return caisseParJeton((await cookies()).get(COOKIE)?.value);
}

export async function poserCaisse(jeton: string): Promise<void> {
  (await cookies()).set(COOKIE, jeton, { httpOnly: true, secure: EN_PROD, sameSite: 'lax', path: '/', maxAge: 2 * 86400 });
}

// L'acheteur peut-il encore accepter une offre en un clic, sur ce tunnel ?
export function unClicOuvert(c: Caisse | null, funnelId: string): c is Caisse {
  return Boolean(c && c.status === 'paid' && c.funnel_id === funnelId && c.one_click_until && new Date(c.one_click_until) > new Date()
    && (c.statut_vente === 'paid' || c.statut_vente === 'partially_refunded'));
}
