// Le cœur commun à tous les moyens de paiement : chaque fournisseur (Whop, Stripe, ou un autre à brancher) traduit
// ses événements en une CommandeNormalisee, puis appelle appliquerCommande() et accueillir(). Rien ici ne dépend
// d'un fournisseur en particulier.
//
// - L'accès se lit dans items[].is_fulfillable, calculé par l'adaptateur du fournisseur à partir de l'état réel de
//   l'abonnement ou du paiement, jamais à partir de métadonnées qu'un acheteur pourrait fabriquer.
// - Seules les commandes qui contiennent un produit relié à l'espace (products.payment_ref ou acces_global) sont gardées.
// - Un état plus ancien que celui en base est ignoré, sauf s'il vient d'être relu chez le fournisseur (`fraiche`).
import 'server-only';
import { q, one, tx } from '../db';
import { normaliserEmail } from '../securite';
import { creerUtilisateur, creerJetonConnexion, VALIDITE_BIENVENUE_MS } from '../comptes';
import { envoyerBienvenue } from '../mails';
import { notifier } from '../notifications';
import { studioOuvert } from '../outils';
import { enregistrerContact, SOURCE_MEMBRE } from '../studio/contacts';
import { REF_TOUT } from './acces';

export type Intervalle = 'month' | 'biweekly' | 'trimester' | 'semester' | 'year';
export type StatutAbonnement = 'active' | 'canceling' | 'past_due' | 'expired';

export interface PaiementNormalise {
  uuid: string;
  status: 'succeeded' | 'refunded' | 'failed' | 'processing';
  paid_at: string | null;
  amount_excl_tax: number | null;
  amount_incl_tax: number | null;
  refunded_amount_excl_tax: number | null;
  currency: string | null;
  /** Reçu ou facture chez le fournisseur (adresse https d'un domaine autorisé). */
  receipt_url?: string | null;
}

export interface LigneNormalisee {
  id: number;
  /** L'identifiant du produit ou du prix chez le fournisseur (comparé à products.payment_ref et acces_global). */
  product_uuid: string | null;
  offer_uuid: string | null;
  title: string | null;
  is_fulfillable: boolean;
}

export interface CommandeNormalisee {
  /** Identifiant stable de la commande dans l'espace, préfixé par le fournisseur (wh_…, st_…, of_…). */
  uuid: string;
  provider: 'whop' | 'stripe' | 'manuel' | string;
  email: string | null;
  prenom?: string | null;
  nom?: string | null;
  mode: 'subscription' | 'one_off';
  interval?: Intervalle | null;
  subscription_status?: StatutAbonnement | null;
  /** AAAA-MM-JJ ou date ISO : fin de la période payée. */
  current_period_ends_at?: string | null;
  amount_excl_tax: number | null;
  currency: string | null;
  first_paid_at: string | null;
  /** Accès offert (pas de revenu) : date du don. */
  access_granted_at?: string | null;
  access_revoked_at?: string | null;
  /** Dernier jour d'accès d'un abonné en cours d'annulation (ou désactivé avant terme) : l'accès reste ouvert
   *  jusque-là, puis se ferme seul (src/lib/acces-echus.ts). null : sans fin (abonné qui se renouvelle).
   *  Absent : la date en base ne change pas. */
  acces_jusqu_au?: string | null;
  customer_order_url?: string | null;
  manage_url?: string | null;
  /** Identifiant du client chez le fournisseur (portail client Stripe). */
  customer_ref?: string | null;
  items: LigneNormalisee[];
  payments: PaiementNormalise[];
  created_at?: string | null;
  updated_at: string | null;
}

export interface Application {
  gardee: boolean;
  raison?: string;
  userId?: string | null;
  email?: string;
  nouveauxProduits: { id: string; title: string; slug: string }[];
}

const DOMAINES_CLIENT = /(^|\.)(whop\.com|stripe\.com)$/;

// Une page client chez le fournisseur (reçu, facture, gestion) : seulement en https, et sur un domaine connu.
export function urlClient(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && DOMAINES_CLIENT.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

const iso = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const jour = (v: string | null | undefined): string | null => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : iso(v)?.slice(0, 10) ?? null);

// Les produits de paiement reliés à l'espace : une formation (products.payment_ref), ou tout l'espace (acces_global).
export async function produitsRelies(): Promise<Map<string, { id: string; title: string; slug: string }>> {
  const rows = await q<{ id: string; title: string; slug: string; payment_ref: string | null }>(`select id, title, slug, payment_ref from products`);
  const relies = new Map<string, { id: string; title: string; slug: string }>();
  for (const r of rows) {
    // Un accès offert depuis l'admin vise la formation elle-même (formation:<id>), sans produit de paiement.
    relies.set(`formation:${r.id}`, { id: r.id, title: r.title, slug: r.slug });
    if (r.payment_ref) relies.set(r.payment_ref, { id: r.id, title: r.title, slug: r.slug });
  }
  relies.set(REF_TOUT, { id: `global:${REF_TOUT}`, title: 'The full members area', slug: '' });
  for (const g of await q<{ product_uuid: string; titre: string }>(`select product_uuid, titre from acces_global`)) {
    relies.set(g.product_uuid, { id: `global:${g.product_uuid}`, title: g.titre, slug: '' });
  }
  return relies;
}

export async function appliquerCommande(o: CommandeNormalisee, fraiche: boolean): Promise<Application> {
  const uuid = o.uuid;
  if (!uuid || !/^[A-Za-z0-9_-]{3,90}$/.test(uuid)) return { gardee: false, raison: 'order has no ID', nouveauxProduits: [] };

  const relies = await produitsRelies();
  const items = o.items.filter((i) => Number.isFinite(i.id));
  if (!items.some((i) => i.product_uuid && relies.has(i.product_uuid))) return { gardee: false, raison: 'no product from this members area', nouveauxProduits: [] };

  const email = normaliserEmail(o.email);
  if (!email) return { gardee: false, raison: 'order has no email address', nouveauxProduits: [] };
  const nom = [o.prenom, o.nom].map((x) => x?.trim()).filter(Boolean).join(' ') || null;

  const misAJour = iso(o.updated_at);
  const avant = await one<{ remote_updated_at: Date | null; ended_at: Date | null }>(
    `select remote_updated_at, ended_at from orders where uuid = $1`, [uuid]);
  if (!fraiche && avant?.remote_updated_at && misAJour && new Date(misAJour) < new Date(avant.remote_updated_at)) {
    return { gardee: false, raison: 'state older than the one stored', nouveauxProduits: [] };
  }

  const payeUneFois = Boolean(iso(o.first_paid_at) || iso(o.access_granted_at));
  const unAcces = items.some((i) => i.is_fulfillable && i.product_uuid && relies.has(i.product_uuid));
  const terminee = payeUneFois && !unAcces;
  const finPeriode = jour(o.current_period_ends_at);
  let finLe: string | null = null;
  if (terminee) {
    if (avant?.ended_at) finLe = new Date(avant.ended_at).toISOString();
    else if (finPeriode && new Date(`${finPeriode}T23:59:59Z`) < new Date()) finLe = new Date(`${finPeriode}T23:59:59Z`).toISOString();
    else finLe = new Date().toISOString();
  }

  const userId = payeUneFois ? (await creerUtilisateur(email, nom)).id : null;

  const avantAcces = new Set((await q<{ product_uuid: string }>(
    `select distinct i.product_uuid from order_items i join orders o on o.uuid = i.order_uuid
     where o.email = $1 and i.is_fulfillable and i.product_uuid is not null`, [email])).map((r) => r.product_uuid));

  await tx(async (t) => {
    await t(
      `insert into orders (uuid, provider, user_id, email, mode, interval, subscription_status, current_period_ends_at, amount_excl_tax,
         currency, first_paid_at, access_granted_at, access_revoked_at, customer_order_url, manage_url, customer_ref,
         remote_created_at, remote_updated_at, ended_at, synced_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19, now())
       on conflict (uuid) do update set provider = excluded.provider, user_id = coalesce(excluded.user_id, orders.user_id),
         email = excluded.email, mode = excluded.mode, interval = excluded.interval,
         subscription_status = excluded.subscription_status, current_period_ends_at = excluded.current_period_ends_at,
         amount_excl_tax = coalesce(excluded.amount_excl_tax, orders.amount_excl_tax), currency = coalesce(excluded.currency, orders.currency),
         first_paid_at = coalesce(orders.first_paid_at, excluded.first_paid_at), access_granted_at = excluded.access_granted_at,
         access_revoked_at = excluded.access_revoked_at,
         customer_order_url = coalesce(excluded.customer_order_url, orders.customer_order_url),
         manage_url = coalesce(excluded.manage_url, orders.manage_url), customer_ref = coalesce(excluded.customer_ref, orders.customer_ref),
         remote_created_at = coalesce(orders.remote_created_at, excluded.remote_created_at),
         remote_updated_at = excluded.remote_updated_at, ended_at = excluded.ended_at, synced_at = now()`,
      [uuid, o.provider, userId, email, o.mode, o.mode === 'subscription' ? o.interval ?? null : null,
        o.mode === 'subscription' ? o.subscription_status ?? null : null, finPeriode, o.amount_excl_tax, o.currency?.toUpperCase() ?? null,
        iso(o.first_paid_at), iso(o.access_granted_at), iso(o.access_revoked_at), urlClient(o.customer_order_url), urlClient(o.manage_url),
        o.customer_ref ?? null, iso(o.created_at), misAJour, finLe],
    );
    await t(`delete from order_items where order_uuid = $1`, [uuid]);
    for (const i of items) {
      await t(`insert into order_items (order_uuid, item_id, product_uuid, offer_uuid, title, is_fulfillable) values ($1,$2,$3,$4,$5,$6)`,
        [uuid, i.id, i.product_uuid, i.offer_uuid, i.title, i.is_fulfillable]);
    }
    for (const p of o.payments.filter((x) => x.uuid)) {
      await t(
        `insert into payments (uuid, order_uuid, status, paid_at, amount_excl_tax, amount_incl_tax, refunded_amount_excl_tax, currency, receipt_url)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (uuid) do update set status = excluded.status, paid_at = coalesce(excluded.paid_at, payments.paid_at),
           amount_excl_tax = coalesce(excluded.amount_excl_tax, payments.amount_excl_tax),
           amount_incl_tax = coalesce(excluded.amount_incl_tax, payments.amount_incl_tax),
           refunded_amount_excl_tax = excluded.refunded_amount_excl_tax, currency = coalesce(excluded.currency, payments.currency),
           receipt_url = coalesce(excluded.receipt_url, payments.receipt_url)`,
        [p.uuid, uuid, p.status, iso(p.paid_at), p.amount_excl_tax, p.amount_incl_tax, p.refunded_amount_excl_tax, p.currency?.toUpperCase() ?? null, urlClient(p.receipt_url)],
      );
    }
    // La fin d'accès d'un abonné qui part : orders.expires_at, la même date que pour un accès offert à durée limitée.
    if (o.acces_jusqu_au !== undefined) await t(`update orders set expires_at = $2 where uuid = $1`, [uuid, iso(o.acces_jusqu_au)]);
  });

  // Un nouveau membre est aussi un contact du studio. Une erreur ici ne doit jamais retenir l'accès qu'il a payé.
  if (userId && !avant && (await studioOuvert())) {
    await enregistrerContact({ email, first_name: o.prenom, last_name: o.nom, source: SOURCE_MEMBRE })
      .catch((e) => console.error(`[contacts] ${e instanceof Error ? e.message : e}`));
  }

  const nouveaux = items
    .filter((i) => i.is_fulfillable && i.product_uuid && relies.has(i.product_uuid) && !avantAcces.has(i.product_uuid))
    .map((i) => relies.get(i.product_uuid!)!);
  const uniques = [...new Map(nouveaux.map((p) => [p.id, p])).values()];
  return { gardee: true, userId, email, nouveauxProduits: uniques };
}

// Après un nouvel accès : la notification dans l'espace, et l'e-mail de bienvenue (avec un lien d'entrée) si demandé.
export async function accueillir(a: Application, envoyerEmail: boolean): Promise<void> {
  if (!a.userId || !a.email || a.nouveauxProduits.length === 0) return;
  for (const p of a.nouveauxProduits) {
    await notifier([a.userId], { title: `Access granted: ${p.title}`, body: 'Enjoy the course!', url: p.slug ? `/p/${p.slug}` : '/accueil' });
  }
  if (envoyerEmail) {
    try {
      const { lien } = await creerJetonConnexion(a.userId, VALIDITE_BIENVENUE_MS);
      await envoyerBienvenue(a.email, a.nouveauxProduits.map((p) => p.title), lien);
    } catch (e) {
      console.error('[bienvenue] email not sent:', (e as Error).message);
    }
  }
}

// Réserve un événement avant de l'appliquer : un renvoi du fournisseur ne s'applique pas deux fois, et deux envois
// simultanés du même événement ne passent pas tous les deux (sinon deux accès appliqués, deux e-mails de bienvenue).
// Une réservation restée « en_cours » plus de 2 minutes (traitement interrompu) se reprend au renvoi suivant.
export async function reserverEvenement(id: string, evenement: string, commande: string | null): Promise<boolean> {
  const r = await q(
    `insert into webhook_events (id, event, order_uuid, result) values ($1, $2, $3, 'en_cours')
     on conflict (id) do update set result = 'en_cours', received_at = now()
     where webhook_events.result <> 'ok'
       and (webhook_events.result <> 'en_cours' or webhook_events.received_at < now() - interval '2 minutes')
     returning id`, [id, evenement, commande]);
  return r.length > 0;
}

// Rend un événement réservé quand son traitement échoue : le renvoi suivant le traitera.
export async function libererEvenement(id: string): Promise<void> {
  await q(`delete from webhook_events where id = $1 and result = 'en_cours'`, [id]);
}

export async function noterEvenement(id: string, evenement: string, commande: string | null, gardee: boolean): Promise<void> {
  // « ok » seulement si la commande a été gardée : un événement ignoré (produit pas encore relié) repasse au renvoi.
  await q(`insert into webhook_events (id, event, order_uuid, result) values ($1,$2,$3,$4)
           on conflict (id) do update set result = excluded.result, received_at = now()`, [id, evenement, commande, gardee ? 'ok' : 'ignoree']);
}

// Le dernier événement reçu d'un fournisseur, pour l'onglet Paiements de l'admin.
export async function noterDernier(fournisseur: string, produit: string | null, relie: boolean): Promise<void> {
  await q(`insert into meta (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur`,
    [`paiement_dernier_${fournisseur}`, JSON.stringify({ quand: new Date().toISOString(), produit, relie })]);
}

export async function dernierEvenement(fournisseur: string): Promise<{ quand: string; produit: string | null; relie: boolean } | null> {
  const r = await one<{ valeur: string }>(`select valeur from meta where cle = $1`, [`paiement_dernier_${fournisseur}`]);
  if (!r) return null;
  try { return JSON.parse(r.valeur); } catch { return null; }
}

// Un accès offert par le formateur depuis l'admin : jamais compté comme revenu.
export async function offrirAcces(email: string, ref: string, titre: string, uuid = `of_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`): Promise<Application> {
  const maintenant = new Date().toISOString();
  return appliquerCommande({
    uuid,
    provider: 'manuel', email, mode: 'one_off', amount_excl_tax: 0, currency: null,
    first_paid_at: null, access_granted_at: maintenant,
    items: [{ id: 1, product_uuid: ref, offer_uuid: null, title: titre, is_fulfillable: true }],
    payments: [], created_at: maintenant, updated_at: maintenant,
  }, true);
}
