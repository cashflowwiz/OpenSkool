// Ce qu'une étape de tunnel vend, relu en base à chaque affichage et à chaque achat : jamais de prix venu du navigateur.
import 'server-only';
import { q, one } from '../../db';
import type { CouponVente, Intervalle, PrixVente } from './calcul';
import { ventesComptees } from './reglages';

export type Requete = <R = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<R[]>;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const estUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export interface PrixEtape extends PrixVente {
  role: 'main' | 'bump';
  titre: string | null;
  texte: string | null;
  offre_description: string;
  image_url: string | null;
  physique: boolean;
  sales_limit: number | null;
  epuise: boolean;
}

export interface EtapeVente {
  id: string;
  kind: string;
  name: string;
  funnel_id: string;
  chemin: string;
  ouverte: boolean;
  prix: PrixEtape[];
}

// Les places prises d'une offre limitée : les lignes vendues et pas remboursées, et celles en cours de paiement.
export async function placesPrises(r: Requete, offerId: string, saufVente: string | null = null): Promise<number> {
  const [n] = await r<{ n: number }>(
    `select count(*)::int as n from sale_items i join sales s on s.id = i.sale_id
     where i.offer_id = $1 and (i.status = 'paid' or (i.status = 'pending' and i.reserved_until > now()))
       and ($2::uuid is null or s.id <> $2::uuid) and ${ventesComptees()}`, [offerId, saufVente]);
  return Number(n.n);
}

const COLONNES_PRIX = `p.id, p.offer_id, o.name as offre, p.label, p.type, p.amount_cents, p.currency, p.interval, p.interval_count,
  p.installments, p.trial_days, p.setup_fee_cents`;

export async function prixDeLEtape(etapeId: string, r: Requete = q): Promise<PrixEtape[]> {
  const rows = await r<Omit<PrixEtape, 'epuise'>>(
    `select ${COLONNES_PRIX}, sp.role, sp.headline as titre, sp.description as texte, o.description as offre_description, o.image_url,
       o.kind = 'physical' as physique, o.sales_limit
     from step_prices sp join prices p on p.id = sp.price_id join offers o on o.id = p.offer_id
     where sp.step_id = $1 and p.archived_at is null and o.archived_at is null
     order by case sp.role when 'main' then 0 else 1 end, sp.position, p.position, p.created_at`, [etapeId]);
  const pris = new Map<string, number>();
  for (const p of rows) if (p.sales_limit !== null && !pris.has(p.offer_id)) pris.set(p.offer_id, await placesPrises(r, p.offer_id));
  const principaux = rows.filter((p) => p.role === 'main');
  const devise = principaux[0]?.currency;
  return rows
    // Un bump dans une autre devise ne peut pas entrer dans le même paiement ; un bump déjà vendu en offre principale, non plus.
    .filter((p) => p.currency === devise && (p.role === 'main' || !principaux.some((m) => m.id === p.id)))
    .map((p) => ({ ...p, interval: p.interval as Intervalle | null, epuise: p.sales_limit !== null && (pris.get(p.offer_id) ?? 0) >= p.sales_limit }));
}

export async function lireEtapeVente(etapeId: string): Promise<EtapeVente | null> {
  if (!estUuid(etapeId)) return null;
  const e = await one<{ id: string; kind: string; name: string; funnel_id: string; tunnel: string; slug: string; ouverte: boolean }>(
    `select s.id, s.kind, s.name, s.funnel_id, f.slug as tunnel, s.slug, (s.published and f.archived_at is null) as ouverte
     from funnel_steps s join funnels f on f.id = s.funnel_id where s.id = $1`, [etapeId]);
  if (!e) return null;
  return { id: e.id, kind: e.kind, name: e.name, funnel_id: e.funnel_id, chemin: `/f/${e.tunnel}/${e.slug}`, ouverte: e.ouverte, prix: await prixDeLEtape(e.id) };
}

// Les pages d'offre qui peuvent suivre le bon de commande : elles décident si la carte doit être gardée, et si une
// adresse de livraison sera nécessaire.
export async function offresDuTunnel(funnelId: string): Promise<{ existe: boolean; physique: boolean }> {
  const r = await one<{ existe: boolean; physique: boolean }>(
    `select count(*) > 0 as existe, coalesce(bool_or(o.kind = 'physical'), false) as physique
     from funnel_steps s join step_prices sp on sp.step_id = s.id and sp.role = 'main' join prices p on p.id = sp.price_id join offers o on o.id = p.offer_id
     where s.funnel_id = $1 and s.kind in ('upsell','downsell') and s.published and p.archived_at is null and o.archived_at is null`, [funnelId]);
  return { existe: Boolean(r?.existe), physique: Boolean(r?.physique) };
}

export const normaliserCode = (v: unknown): string | null => {
  const c = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z0-9_-]{2,40}$/.test(c) ? c : null;
};

export interface CouponLu extends CouponVente { id: string }

// Un coupon utilisable maintenant, ou la raison de son refus. `verrouiller` : dans la transaction qui le réserve.
export async function lireCoupon(r: Requete, code: string, opts: { verrouiller?: boolean; saufVente?: string | null } = {}): Promise<CouponLu | { refus: string }> {
  const [c] = await r<{ id: string; code: string; kind: 'percent' | 'fixed'; value: string; currency: string | null; offer_ids: string[]; recurring: boolean; max_uses: number | null; used: number; expire: boolean; archive: boolean }>(
    `select id, code, kind, value, currency, array(select x::text from unnest(offer_ids) x) as offer_ids, recurring, max_uses, used,
       (expires_at is not null and expires_at <= now()) as expire, archived_at is not null as archive
     from coupons where code = $1 ${opts.verrouiller ? 'for update' : ''}`, [code]);
  if (!c || c.archive) return { refus: 'This code isn’t valid.' };
  if (c.expire) return { refus: 'This code has expired.' };
  if (c.max_uses !== null) {
    const [n] = await r<{ n: number }>(
      `select count(*)::int as n from sales s where s.coupon_id = $1 and s.status = 'pending' and s.reserved_until > now()
         and ($2::uuid is null or s.id <> $2::uuid) and ${ventesComptees()}`, [c.id, opts.saufVente ?? null]);
    if (Number(c.used) + Number(n.n) >= c.max_uses) return { refus: 'This code has been used up.' };
  }
  return { id: c.id, code: c.code, kind: c.kind, value: Number(c.value), currency: c.currency, offer_ids: c.offer_ids, recurring: c.recurring };
}
