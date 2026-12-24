-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Ce que le module Ventes ajoute aux tables du studio (db/schema-1-studio.sql) : src/lib/studio/ventes/.
-- Les montants fixes des coupons (coupons.value quand kind = 'fixed') sont en centimes, comme tous les montants.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

-- ── Ventes ──────────────────────────────────────────────────────────────────────────────────────────────────
-- test : payée en mode d'essai (cartes simulées, ou clé de test chez Stripe). Hors développement, ces ventes n'entrent
-- dans aucun chiffre, ne prennent aucune place d'une offre limitée et n'usent aucun coupon.
alter table sales add column if not exists test boolean not null default false;
alter table sales add column if not exists paid_at timestamptz;
-- Une vente en attente de paiement garde sa place (limite de ventes, coupon) jusqu'à cette heure.
alter table sales add column if not exists reserved_until timestamptz;
-- Les événements de la vente sont partis (une seule fois), puis le nombre de lignes que le reçu envoyé a listées.
alter table sales add column if not exists delivered_at timestamptz;
alter table sales add column if not exists claimed_at timestamptz;
alter table sales add column if not exists receipt_items int not null default 0;
-- L'adresse de livraison, quand une ligne est un produit physique : {"line1","line2","city","zip","state","country"}.
alter table sales add column if not exists shipping jsonb;

-- ── Passage en caisse ───────────────────────────────────────────────────────────────────────────────────────
alter table checkouts add column if not exists test boolean not null default false;
-- La clé du formulaire affiché : un double envoi du même formulaire retombe sur le même passage.
alter table checkouts add column if not exists form_key text;
-- Chaque essai de paiement du même passage porte un numéro : il entre dans les clés d'idempotence.
alter table checkouts add column if not exists attempt int not null default 0;
alter table checkouts add column if not exists busy_until timestamptz;
-- La page de paiement du prestataire, quand il en a une.
alter table checkouts add column if not exists session_ref text;
alter table checkouts add column if not exists session_url text;
-- Le texte exact accepté en payant (carte gardée, renouvellement), et quand.
alter table checkouts add column if not exists agreement text;
alter table checkouts add column if not exists agreed_at timestamptz;
-- Le nom tapé dans le bon de commande : il ne complète un contact déjà connu qu'une fois la commande payée.
alter table checkouts add column if not exists buyer jsonb;
-- Avant le 24/12/2026, une personne effacée laissait ici le nom et l'adresse tapés en payant (effacerContact, src/lib/studio/contacts.ts).
update checkouts c set buyer = null from contacts k where k.id = c.contact_id and k.deleted_at is not null and c.buyer is not null;
update sales s set shipping = jsonb_build_object('country', s.shipping->'country') from contacts k
  where k.id = s.contact_id and k.deleted_at is not null and s.shipping <> jsonb_build_object('country', s.shipping->'country');
create unique index if not exists checkouts_form_key on checkouts(form_key) where form_key is not null;
create index if not exists checkouts_session on checkouts(session_ref) where session_ref is not null;
create index if not exists checkouts_sale on checkouts(sale_id);

-- ── Lignes ──────────────────────────────────────────────────────────────────────────────────────────────────
-- amount_cents : dû à l'achat avant remise (prix et frais de départ) ; discount_cents : la remise du coupon.
-- status : une ligne d'upsell s'écrit avant son débit ; seules « paid » et « refunded » ont été achetées.
alter table sale_items add column if not exists status text not null default 'pending' check (status in ('pending','paid','failed','refunded'));
alter table sale_items add column if not exists attempt int not null default 0;
alter table sale_items add column if not exists busy_until timestamptz;
alter table sale_items add column if not exists reserved_until timestamptz;
alter table sale_items add column if not exists session_ref text;
alter table sale_items add column if not exists session_url text;
alter table sale_items add column if not exists paid_at timestamptz;
alter table sale_items add column if not exists delivered_at timestamptz;
alter table sale_items add column if not exists claimed_at timestamptz;
alter table sale_items add column if not exists refunded_cents int not null default 0;
alter table sale_items add column if not exists position int not null default 0;
-- Ce que l'offre donnait au moment de l'achat (offers.grants), et les tags que cette ligne a vraiment posés.
alter table sale_items add column if not exists grants jsonb not null default '{}';
alter table sale_items add column if not exists tags_added jsonb not null default '[]';
-- Les paiements à venir, calculés à l'achat (src/lib/studio/ventes/calcul.ts, Suite) ; null pour un achat unique.
alter table sale_items add column if not exists plan jsonb;
create unique index if not exists sale_items_unicite on sale_items(sale_id, step_id, price_id);
create index if not exists sale_items_offer on sale_items(offer_id, status);
create index if not exists sale_items_session on sale_items(session_ref) where session_ref is not null;

-- ── Débits ──────────────────────────────────────────────────────────────────────────────────────────────────
-- Ce que chaque débit a encaissé, ligne par ligne (remise déduite, frais compris) : la somme égale charges.amount_cents.
create table if not exists charge_items (
  charge_id uuid not null references charges(id) on delete cascade,
  sale_item_id uuid not null references sale_items(id) on delete cascade,
  amount_cents int not null check (amount_cents >= 0),
  refunded_cents int not null default 0 check (refunded_cents >= 0),
  primary key (charge_id, sale_item_id)
);
create index if not exists charge_items_item on charge_items(sale_item_id);

-- Un litige ouvert par la banque du client : open, won ou lost.
alter table charges add column if not exists dispute_status text check (dispute_status is null or dispute_status in ('open','won','lost'));
alter table charges add column if not exists disputed_at timestamptz;

-- charge.succeeded est parti pour ce débit : une seule fois.
alter table charges add column if not exists announced_at timestamptz;

create table if not exists refunds (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references charges(id) on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  -- [{"sale_item_id": uuid, "amount_cents": n}] : la part de chaque ligne.
  lines jsonb not null default '[]',
  provider_ref text unique,
  status text not null default 'pending' check (status in ('pending','succeeded','failed')),
  reason text,
  created_by uuid references users(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists refunds_charge on refunds(charge_id);

-- ── Abonnements ─────────────────────────────────────────────────────────────────────────────────────────────
-- amount_cents porte le montant de chaque paiement, remise récurrente déduite ; next_discount_cents, la remise du seul
-- prochain paiement (un coupon « premier paiement » posé sur un essai gratuit).
alter table subscriptions add column if not exists next_discount_cents int not null default 0;
-- L'abonnement n'a pas pu s'ouvrir chez le prestataire : la raison, jusqu'à ce qu'un nouvel essai réussisse.
alter table subscriptions add column if not exists sync_error text;
create index if not exists subscriptions_sale on subscriptions(sale_id);
create unique index if not exists subscriptions_item on subscriptions(sale_item_id);

-- Les liens envoyés au client pour changer de carte ou résilier, sans connexion.
create table if not exists subscription_links (
  token_hash text primary key,
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ── Upsells ─────────────────────────────────────────────────────────────────────────────────────────────────
-- La réponse d'un acheteur à chaque page d'offre : compte les acceptations, et n'émet qu'une fois.
create table if not exists upsell_answers (
  sale_id uuid not null references sales(id) on delete cascade,
  step_id uuid not null references funnel_steps(id) on delete cascade,
  answer text not null check (answer in ('yes','no')),
  at timestamptz not null default now(),
  primary key (sale_id, step_id)
);

-- Les objets créés une fois chez Stripe (un produit par offre et par compte), pour les réutiliser.
create table if not exists stripe_refs (
  cle text primary key,
  ref text not null,
  created_at timestamptz not null default now()
);

-- ── Whop ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Quand Whop encaisse, l'acheteur paie sur une page du site (/paiement/whop) qui affiche le formulaire de carte de
-- Whop. Une ligne par page ouverte : ce qui est dû, et le paiement essayé. La carte, elle, ne passe jamais ici.
create table if not exists whop_pages (
  id text primary key,
  -- La demande qui a ouvert la page (passage, offre ou abonnement, et son numéro d'essai) : la même rend la même page.
  cle text not null unique,
  sale_id uuid not null references sales(id) on delete cascade,
  sale_item_id uuid,
  -- Rempli quand la page sert à changer la carte d'un abonnement, ou à payer son échéance en retard.
  subscription_id uuid references subscriptions(id) on delete cascade,
  -- Ce que le paiement porte en plus chez Whop, pour être reconnu (l'échéance payée).
  metadata jsonb not null default '{}',
  amount_cents int not null check (amount_cents >= 0),
  currency text not null,
  -- [{"titre","montant_cents"}] : ce que la page liste, et ce qui suivra.
  lines jsonb not null default '[]',
  mention text not null default '',
  save_card boolean not null default true,
  back_url text not null,
  expires_at timestamptz not null,
  closed_at timestamptz,
  busy_until timestamptz,
  attempt int not null default 0,
  -- Le jeton à usage unique de l'essai parti, gardé tant que Whop n'a pas répondu : il permet de rejouer sa demande.
  token text,
  payment_ref text,
  created_at timestamptz not null default now()
);
create index if not exists whop_pages_sale on whop_pages(sale_id);

-- Le débit d'une échéance tenue par le studio : son numéro, depuis quand il attend sa réponse, et jusqu'à quand un
-- passage s'en occupe.
alter table subscriptions add column if not exists charge_attempt int not null default 0;
alter table subscriptions add column if not exists charging_at timestamptz;
alter table subscriptions add column if not exists charging_until timestamptz;

-- ── Offres ──────────────────────────────────────────────────────────────────────────────────────────────────
-- Une limite de 0 veut dire « épuisé » : les premières installations la refusaient.
alter table offers drop constraint if exists offers_sales_limit_check;
alter table offers add constraint offers_sales_limit_check check (sales_limit is null or sales_limit >= 0);
