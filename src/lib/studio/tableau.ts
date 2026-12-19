// Les chiffres du tableau de bord du studio. Les revenus sont encaissés, remboursements déduits ; les ventes d'essai
// n'y entrent qu'en développement.
import 'server-only';
import { q, one } from '../db';
import { deviseParDefaut, fuseau } from '../config';
import { emailsManquants } from '../domaine';
import { ventesComptees } from './ventes/reglages';

export type Jours = 7 | 30 | 90;
const REELLES = `and ${ventesComptees()}`;

/** Les devises dans lesquelles on a encaissé, la plus utilisée d'abord. */
export async function devises(): Promise<string[]> {
  const r = await q<{ currency: string }>(`select c.currency from charges c join sales s on s.id = c.sale_id where c.status in ('succeeded','partially_refunded','refunded') ${REELLES} group by 1 order by sum(c.amount_cents) desc`);
  return r.length ? r.map((x) => x.currency) : [deviseParDefaut()];
}

export interface Chiffres { revenu: number; revenuAvant: number; commandes: number; commandesAvant: number; contacts: number; contactsAvant: number; mrr: number; abonnes: number; visiteurs: number; visiteursAvant: number }

// Une période va du début du premier jour (fuseau du site) à maintenant ; la précédente a la même longueur, juste avant.
export async function chiffres(jours: Jours, devise: string): Promise<Chiffres> {
  const r = await one<Record<string, string | number>>(
    `with p as (select (date_trunc('day', now() at time zone $1) - make_interval(days => $2 - 1)) at time zone $1 as debut),
          b as (select debut, debut - make_interval(days => $2) as avant from p)
     select
       (select coalesce(sum(c.amount_cents - c.refunded_cents),0) from charges c join sales s on s.id = c.sale_id, b where c.at >= b.debut and c.currency = $3 and c.status in ('succeeded','partially_refunded','refunded') ${REELLES}) as revenu,
       (select coalesce(sum(c.amount_cents - c.refunded_cents),0) from charges c join sales s on s.id = c.sale_id, b where c.at >= b.avant and c.at < b.debut and c.currency = $3 and c.status in ('succeeded','partially_refunded','refunded') ${REELLES}) as revenu_avant,
       (select count(*) from sales s, b where s.created_at >= b.debut and s.status in ('paid','partially_refunded','refunded') ${REELLES}) as commandes,
       (select count(*) from sales s, b where s.created_at >= b.avant and s.created_at < b.debut and s.status in ('paid','partially_refunded','refunded') ${REELLES}) as commandes_avant,
       (select count(*) from contacts k, b where k.created_at >= b.debut and k.deleted_at is null) as contacts,
       (select count(*) from contacts k, b where k.created_at >= b.avant and k.created_at < b.debut and k.deleted_at is null) as contacts_avant,
       (select count(distinct v.visitor) from page_views v, b where v.at >= b.debut) as visiteurs,
       (select count(distinct v.visitor) from page_views v, b where v.at >= b.avant and v.at < b.debut) as visiteurs_avant,
       (select coalesce(sum(a.amount_cents * case a.interval when 'day' then 365.0 / 12 when 'week' then 52.0 / 12 when 'month' then 1 else 1.0 / 12 end / a.interval_count),0)
          from subscriptions a join sales s on s.id = a.sale_id where a.status in ('active','past_due') and a.installments_total is null and a.currency = $3 ${REELLES}) as mrr,
       (select count(*) from subscriptions a join sales s on s.id = a.sale_id where a.status in ('active','past_due') and a.installments_total is null ${REELLES}) as abonnes`,
    [fuseau(), jours, devise]);
  const n = (k: string) => Math.round(Number(r![k]));
  return { revenu: n('revenu'), revenuAvant: n('revenu_avant'), commandes: n('commandes'), commandesAvant: n('commandes_avant'), contacts: n('contacts'), contactsAvant: n('contacts_avant'), mrr: n('mrr'), abonnes: n('abonnes'), visiteurs: n('visiteurs'), visiteursAvant: n('visiteurs_avant') };
}

/** Le revenu par jour ; par semaine au-delà de 30 jours, pour que chaque barre reste lisible. */
export async function serieRevenu(jours: Jours, devise: string): Promise<{ debut: string; cents: number }[]> {
  const pas = jours === 90 ? 7 : 1;
  const r = await q<{ debut: string; cents: string }>(
    `with b as (select generate_series(date_trunc('day', now() at time zone $1) - make_interval(days => $2 - 1), date_trunc('day', now() at time zone $1), make_interval(days => $4)) as debut)
     select to_char(b.debut, 'YYYY-MM-DD') as debut, coalesce(sum(x.net), 0) as cents
     from b left join (select (c.at at time zone $1) as quand, c.amount_cents - c.refunded_cents as net from charges c join sales s on s.id = c.sale_id
                       where c.currency = $3 and c.status in ('succeeded','partially_refunded','refunded') ${REELLES}) x
       on x.quand >= b.debut and x.quand < b.debut + make_interval(days => $4)
     group by b.debut order by b.debut`, [fuseau(), jours, devise, pas]);
  return r.map((x) => ({ debut: x.debut, cents: Number(x.cents) }));
}

export interface VenteRecente { id: string; number: string; nom: string; titres: string | null; cents: number; currency: string; created_at: string }
export async function ventesRecentes(): Promise<VenteRecente[]> {
  const r = await q<VenteRecente>(
    `select s.id, s.number, s.currency, s.created_at, coalesce(nullif(trim(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'')), ''), k.email, k.phone) as nom,
       (select string_agg(i.title, ', ' order by array_position(array['main','bump','upsell','downsell'], i.role), i.created_at) from sale_items i where i.sale_id = s.id and i.status in ('paid','refunded')) as titres,
       (select coalesce(sum(c.amount_cents - c.refunded_cents),0) from charges c where c.sale_id = s.id and c.status in ('succeeded','partially_refunded','refunded')) as cents
     from sales s join contacts k on k.id = s.contact_id where s.status in ('paid','partially_refunded','refunded') ${REELLES} order by s.created_at desc limit 8`);
  return r.map((x) => ({ ...x, cents: Number(x.cents) }));
}

export interface Depart { id: string; titre: string; texte: string; href: string; bouton: string; fait: boolean }
/** Les premiers pas, cochés d'après ce qui existe vraiment ; la liste disparaît quand tout est fait. */
export async function premiersPas(): Promise<Depart[]> {
  const emails = await emailsManquants();
  const r = await one<Record<string, boolean>>(
    `select exists(select 1 from offers where archived_at is null) as offre,
       exists(select 1 from funnels f join funnel_steps s on s.funnel_id = f.id where f.archived_at is null and s.published) as tunnel,
       exists(select 1 from step_prices) as vend,
       (exists(select 1 from reglages where cle in ('STRIPE_SECRET_KEY','WHOP_API_KEY')) or $1) as paiement,
       exists(select 1 from meta where cle = 'studio_expediteur' and valeur::jsonb ->> 'adresse_postale' <> '') as expediteur,
       exists(select 1 from automations where active) as automatisation`, [Boolean(process.env.STRIPE_SECRET_KEY?.trim() || process.env.WHOP_API_KEY?.trim())]);
  return [
    { id: 'emails', titre: 'Turn on your emails', texte: emails?.texte ?? '', href: emails?.href ?? '', bouton: emails?.bouton ?? '', fait: !emails },
    { id: 'offre', titre: 'Create your first offer', texte: 'What you sell, its price, and what the buyer receives.', href: '/studio/offres', bouton: 'Add an offer', fait: r!.offre },
    { id: 'tunnel', titre: 'Build a funnel', texte: 'The pages that turn a visitor into a customer.', href: '/studio/tunnels', bouton: 'New funnel', fait: r!.tunnel && r!.vend },
    { id: 'paiement', titre: 'Connect Stripe or Whop', texte: 'Money goes straight to your account.', href: '/studio/ventes?onglet=payments', bouton: 'Connect', fait: r!.paiement },
    { id: 'expediteur', titre: 'Set your sender', texte: 'The name and address your emails leave with.', href: '/studio/reglages', bouton: 'Set up', fait: r!.expediteur },
    { id: 'automatisation', titre: 'Turn on an automation', texte: 'Welcome new contacts and follow up on orders by itself.', href: '/studio/automatisations', bouton: 'Choose one', fait: r!.automatisation },
  ];
}
