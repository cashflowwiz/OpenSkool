// Les offres, leurs prix et les coupons, côté administration. Un prix déjà vendu garde son montant pour toujours : le
// changer crée un nouveau prix, qui prend sa place sur les pages de tunnel, et archive l'ancien.
import 'server-only';
import { q, one, tx } from '../../db';
import { urlSure } from '../../securite';
import { enCentimes } from '../argent';
import type { Commission } from '../affiliation/programme';
import type { Dons } from './acces';
import type { Intervalle } from './calcul';
import { ErreurVente } from './fournisseurs/types';
import { estUuid, normaliserCode, type Requete } from './lecture';
import { DEVISES, ventesComptees } from './reglages';

export interface Offre {
  id: string; name: string; description: string; kind: 'digital' | 'physical'; image_url: string | null; grants: Dons; commission: Commission | null;
  sales_limit: number | null; archived_at: string | null; created_at: string;
}
export interface PrixOffre {
  id: string; offer_id: string; label: string; type: 'one_time' | 'subscription' | 'payment_plan'; amount_cents: number; currency: string; interval: Intervalle | null;
  interval_count: number; installments: number | null; trial_days: number; setup_fee_cents: number; archived_at: string | null; vendus: number; pages: number;
}

export const lireOffre = async (id: string): Promise<Offre | null> => (estUuid(id) ? one<Offre>(`select * from offers where id = $1`, [id]) : null);

export async function prixDeLOffre(offerId: string): Promise<PrixOffre[]> {
  return q<PrixOffre>(
    `select p.*, (select count(*)::int from sale_items i where i.price_id = p.id and i.status in ('paid','refunded')) as vendus, (select count(distinct sp.step_id)::int from step_prices sp where sp.price_id = p.id) as pages
     from prices p where p.offer_id = $1 order by p.archived_at is not null, p.position, p.created_at`, [offerId]);
}

export interface OffreListee extends Offre { prix: PrixOffre[]; vendues: number; encaisse: { currency: string; cents: number }[] }
export async function listeOffres(archivees: boolean): Promise<OffreListee[]> {
  const offres = await q<Offre>(`select * from offers where (archived_at is not null) = $1 order by created_at desc`, [archivees]);
  if (offres.length === 0) return [];
  const [prix, ventes, gains] = await Promise.all([
    q<PrixOffre>(`select p.*, 0 as vendus, 0 as pages from prices p where p.archived_at is null order by p.position, p.created_at`),
    q<{ offer_id: string; n: number }>(`select i.offer_id, count(*)::int as n from sale_items i join sales s on s.id = i.sale_id where i.status = 'paid' and ${ventesComptees()} group by 1`),
    q<{ offer_id: string; currency: string; cents: number }>(
      `select i.offer_id, c.currency, sum(ci.amount_cents - ci.refunded_cents)::int as cents from charge_items ci join sale_items i on i.id = ci.sale_item_id join charges c on c.id = ci.charge_id
       join sales s on s.id = i.sale_id where ${ventesComptees()} group by 1, 2 having sum(ci.amount_cents - ci.refunded_cents) > 0`),
  ]);
  return offres.map((o) => ({
    ...o, prix: prix.filter((p) => p.offer_id === o.id), vendues: Number(ventes.find((v) => v.offer_id === o.id)?.n ?? 0),
    encaisse: gains.filter((g) => g.offer_id === o.id).map((g) => ({ currency: g.currency, cents: Number(g.cents) })),
  }));
}

// ── Prix ────────────────────────────────────────────────────────────────────────────────────────────────────
type SaisiePrix = Pick<PrixOffre, 'label' | 'type' | 'amount_cents' | 'currency' | 'interval' | 'interval_count' | 'installments' | 'trial_days' | 'setup_fee_cents'>;
// Les cartes ne prennent pas moins ; une échéance ne dépasse pas un an.
const MINIMUM = 50;
const MAX_INTERVALLE: Record<Intervalle, number> = { day: 365, week: 52, month: 12, year: 1 };
const entier = (v: unknown, defaut: number): number => { const s = String(v ?? '').trim(); return s === '' ? defaut : /^\d{1,5}$/.test(s) ? Number(s) : NaN; };

export function lirePrix(f: FormData): SaisiePrix {
  const type = String(f.get('type')) as PrixOffre['type'];
  if (!['one_time', 'subscription', 'payment_plan'].includes(type)) throw new ErreurVente('Choose how this price is paid.');
  const currency = String(f.get('currency') ?? '');
  if (!DEVISES.includes(currency)) throw new ErreurVente('Choose a currency.');
  const amount_cents = enCentimes(f.get('amount'));
  if (amount_cents === null || amount_cents > 99_999_999) throw new ErreurVente('Enter the price, like 49 or 49.50.');
  if (amount_cents < MINIMUM && (amount_cents > 0 || type !== 'one_time')) throw new ErreurVente('Enter at least 0.50. A one-time price can also be 0.');
  const label = String(f.get('label') ?? '').trim().slice(0, 80);
  if (type === 'one_time') return { label, type, amount_cents, currency, interval: null, interval_count: 1, installments: null, trial_days: 0, setup_fee_cents: 0 };
  const interval = String(f.get('interval')) as Intervalle;
  const interval_count = entier(f.get('interval_count'), 1);
  if (!(interval in MAX_INTERVALLE) || !(interval_count >= 1)) throw new ErreurVente('Enter how often the customer pays.');
  if (interval_count > MAX_INTERVALLE[interval]) throw new ErreurVente('The time between two payments can be one year at most.');
  const installments = type === 'payment_plan' ? entier(f.get('installments'), NaN) : null;
  if (installments !== null && !(installments >= 2 && installments <= 60)) throw new ErreurVente('Enter 2 to 60 payments.');
  const trial_days = entier(f.get('trial_days'), 0);
  if (!(trial_days <= 730)) throw new ErreurVente('A free trial can last 730 days at most.');
  const frais = String(f.get('setup_fee') ?? '').trim();
  const setup_fee_cents = frais ? enCentimes(frais) : 0;
  if (setup_fee_cents === null || (setup_fee_cents > 0 && setup_fee_cents < MINIMUM) || setup_fee_cents > 99_999_999) throw new ErreurVente('Enter a setup fee of at least 0.50, or leave it empty.');
  return { label, type, amount_cents, currency, interval, interval_count, installments, trial_days, setup_fee_cents };
}

async function insererPrix(t: Requete, offerId: string, p: SaisiePrix): Promise<string> {
  const [r] = await t<{ id: string }>(
    `insert into prices (offer_id, label, type, amount_cents, currency, interval, interval_count, installments, trial_days, setup_fee_cents, position)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position) + 1, 0) from prices where offer_id = $1)) returning id`,
    [offerId, p.label, p.type, p.amount_cents, p.currency, p.interval, p.interval_count, p.installments, p.trial_days, p.setup_fee_cents]);
  return r.id;
}

export async function creerOffre(nom: string, p: SaisiePrix): Promise<string> {
  return tx(async (t) => {
    const [o] = await t<{ id: string }>(`insert into offers (name) values ($1) returning id`, [nom]);
    await insererPrix(t, o.id, p);
    return o.id;
  });
}
export const ajouterPrix = (offerId: string, p: SaisiePrix): Promise<string> => tx((t) => insererPrix(t, offerId, p));

/** Change un prix. Déjà vendu (ou en cours de paiement), il est remplacé par un nouveau, à la même place sur les pages. */
export async function modifierPrix(id: string, p: SaisiePrix): Promise<'modifie' | 'remplace'> {
  return tx(async (t) => {
    const [a] = await t<PrixOffre>(`select * from prices where id = $1 and archived_at is null for update`, [id]);
    if (!a) throw new ErreurVente('This price no longer exists.');
    const pareil = (['type', 'amount_cents', 'currency', 'interval', 'interval_count', 'installments', 'trial_days', 'setup_fee_cents'] as const).every((k) => a[k] === p[k]);
    const vendu = (await t(`select 1 from sale_items where price_id = $1 limit 1`, [id])).length > 0;
    if (pareil || !vendu) {
      await t(`update prices set label = $2, type = $3, amount_cents = $4, currency = $5, interval = $6, interval_count = $7, installments = $8, trial_days = $9, setup_fee_cents = $10 where id = $1`,
        [id, p.label, p.type, p.amount_cents, p.currency, p.interval, p.interval_count, p.installments, p.trial_days, p.setup_fee_cents]);
      return 'modifie';
    }
    const nouveau = await insererPrix(t, a.offer_id, p);
    await t(`update prices set position = $2 where id = $1`, [nouveau, (a as unknown as { position: number }).position]);
    await t(`update step_prices set price_id = $2 where price_id = $1`, [id, nouveau]);
    await t(`update prices set archived_at = now() where id = $1`, [id]);
    return 'remplace';
  });
}

// ── Ce que l'offre donne ────────────────────────────────────────────────────────────────────────────────────
export async function lireDons(f: FormData): Promise<Dons> {
  const existants = async (table: 'products' | 'tags' | 'sequences', ids: string[]) =>
    (await q<{ id: string }>(`select id::text as id from ${table} where id::text in (select jsonb_array_elements_text($1::text::jsonb))`, [JSON.stringify(ids)])).map((r) => r.id);
  const choix = (nom: string) => f.getAll(nom).filter(estUuid);
  const files: { name: string; url: string }[] = [];
  const noms = f.getAll('file_name').map(String), urls = f.getAll('file_url').map(String);
  for (let i = 0; i < Math.min(urls.length, 50); i++) {
    const u = urls[i].trim(), n = (noms[i] ?? '').trim().slice(0, 120);
    if (!u && !n) continue;
    const url = urlSure(u);
    if (!url || !url.startsWith('https://')) throw new ErreurVente(`Enter a link that starts with https:// for “${n || 'your file'}”.`);
    files.push({ name: n || 'Download', url });
  }
  const whole_space = f.get('whole_space') === 'on';
  const [courses, tags, sequences] = await Promise.all([existants('products', choix('courses')), existants('tags', choix('tags')), existants('sequences', choix('sequences'))]);
  return { ...(whole_space ? { whole_space: true } : {}), ...(courses.length ? { courses } : {}), ...(tags.length ? { tags } : {}), ...(sequences.length ? { sequences } : {}), ...(files.length ? { files } : {}) };
}

// ── Coupons ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface Coupon {
  id: string; code: string; name: string; kind: 'percent' | 'fixed'; value: number; currency: string | null; offer_ids: string[]; recurring: boolean; max_uses: number | null;
  used: number; expires_at: string | null; jour: string | null; expire: boolean; archived_at: string | null;
}
// `jour` : le dernier jour où le code marche, dans le fuseau du site (expires_at en est la fin).
export async function listeCoupons(fuseau: string): Promise<Coupon[]> {
  const r = await q<Coupon>(
    `select id, code, name, kind, value::float8 as value, currency, array(select x::text from unnest(offer_ids) x) as offer_ids, recurring, max_uses, used, expires_at, archived_at,
       to_char((expires_at - interval '1 second') at time zone $1, 'YYYY-MM-DD') as jour, coalesce(expires_at <= now(), false) as expire
     from coupons order by archived_at is not null, created_at desc`, [fuseau]);
  return r;
}

export async function ecrireCoupon(id: string | null, f: FormData, fuseau: string): Promise<void> {
  const code = normaliserCode(f.get('code'));
  if (!id && !code) throw new ErreurVente('Enter a code with letters, numbers, - or _ (2 to 40 characters).');
  const kind = f.get('kind') === 'fixed' ? 'fixed' : 'percent';
  const brut = String(f.get('value') ?? '').trim().replace(',', '.');
  let value: number, currency: string | null = null;
  if (kind === 'percent') {
    value = /^\d{1,3}(\.\d{1,2})?$/.test(brut) ? Number(brut) : 0;
    if (!(value > 0 && value <= 100)) throw new ErreurVente('Enter a percentage between 1 and 100.');
  } else {
    value = enCentimes(brut) ?? 0;
    currency = String(f.get('currency') ?? '');
    if (!(value > 0) || value > 99_999_999) throw new ErreurVente('Enter the amount to take off, like 20.');
    if (!DEVISES.includes(currency)) throw new ErreurVente('Choose a currency.');
  }
  const max = entier(f.get('max_uses'), 0);
  if (!(max >= 0)) throw new ErreurVente('Enter how many times this code can be used, or leave it empty.');
  const jour = String(f.get('expires') ?? '');
  if (jour && !/^\d{4}-\d{2}-\d{2}$/.test(jour)) throw new ErreurVente('Choose a valid end date.');
  const offres = f.get('toutes') === 'oui' ? [] : f.getAll('offers').filter(estUuid);
  if (f.get('toutes') !== 'oui' && offres.length === 0) throw new ErreurVente('Choose at least one offer, or apply the code to all offers.');
  const valeurs = [String(f.get('name') ?? '').trim().slice(0, 120), kind, value, currency, offres.join(','), f.get('recurring') === 'every', max || null, jour || null, fuseau];
  if (id) {
    await q(`update coupons set name = $2, kind = $3, value = $4, currency = $5, offer_ids = coalesce(string_to_array(nullif($6, ''), ',')::uuid[], '{}'), recurring = $7, max_uses = $8,
               expires_at = (($9::text)::date + 1)::timestamp at time zone $10 where id = $1`, [id, ...valeurs]);
    return;
  }
  const r = await one(`insert into coupons (code, name, kind, value, currency, offer_ids, recurring, max_uses, expires_at)
    values ($1,$2,$3,$4,$5,coalesce(string_to_array(nullif($6, ''), ',')::uuid[], '{}'),$7,$8,(($9::text)::date + 1)::timestamp at time zone $10) on conflict (code) do nothing returning id`, [code, ...valeurs]);
  if (!r) throw new ErreurVente('This code already exists.');
}
