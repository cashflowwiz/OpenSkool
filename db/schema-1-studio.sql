-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Le studio : contacts, offres, tunnels, ventes, e-mails, SMS, automatisations, affiliation.
-- Lu après db/schema.sql (l'espace membre). Même règle : tout est « if not exists », et une base déjà en service
-- évolue par des « alter table … add column if not exists » ajoutés en fin de fichier, jamais en réécrivant une table.
-- Les modules ajoutent leurs propres colonnes dans db/schema-2-<module>.sql.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

-- ── Contacts ────────────────────────────────────────────────────────────────────────────────────────────────
-- Le centre de tout : chaque formulaire, achat, e-mail ou SMS s'accroche à un contact.
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  email text unique check (email is null or email = lower(email)),
  -- Le téléphone au format international (E.164), seul format que Twilio accepte.
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  first_name text,
  last_name text,
  -- Les champs personnalisés, par clé (contact_fields.key).
  fields jsonb not null default '{}',
  -- E-mails : unconfirmed tant que la double confirmation attend ; unsubscribed, bounced et complained ne reçoivent
  -- plus d'e-mails de marketing (les e-mails de service, reçu ou accès, partent toujours sauf bounced).
  email_status text not null default 'active' check (email_status in ('active','unconfirmed','unsubscribed','bounced','complained')),
  -- SMS : rien ne part sans accord (opted_in) ; STOP le passe à opted_out.
  sms_status text not null default 'none' check (sms_status in ('none','opted_in','opted_out')),
  source text,
  source_url text,
  -- La provenance : la première fois, puis la dernière (utm_*, referrer, page d'arrivée, date).
  first_touch jsonb,
  last_touch jsonb,
  -- L'affilié qui a amené ce contact (lien suivi, dernier clic).
  affiliate_id uuid,
  -- Le compte de l'espace membre, quand le contact en a un.
  user_id uuid references users(id) on delete set null,
  -- Jeton des liens personnels : désinscription, préférences, confirmation.
  token text not null unique,
  confirmed_at timestamptz,
  last_activity_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (email is not null or phone is not null)
);
create index if not exists contacts_created on contacts(created_at desc);
create index if not exists contacts_phone on contacts(phone);
create index if not exists contacts_user on contacts(user_id);

create table if not exists tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create table if not exists contact_tags (
  contact_id uuid not null references contacts(id) on delete cascade,
  tag_id uuid not null references tags(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (contact_id, tag_id)
);
create index if not exists contact_tags_tag on contact_tags(tag_id);

create table if not exists contact_fields (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null,
  type text not null default 'text' check (type in ('text','number','date','select','checkbox')),
  options jsonb not null default '[]',
  position int not null default 0
);

-- Le journal : tout ce qui arrive à un contact. Les déclencheurs, les filtres et les chiffres le lisent.
create table if not exists events (
  id bigint generated always as identity primary key,
  contact_id uuid references contacts(id) on delete cascade,
  type text not null,
  data jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists events_contact on events(contact_id, at desc);
create index if not exists events_type on events(type, at desc);

-- Les accords (e-mail, SMS) : le texte exact montré, la date, l'empreinte de l'adresse IP, la page.
create table if not exists consents (
  id bigint generated always as identity primary key,
  contact_id uuid not null references contacts(id) on delete cascade,
  channel text not null check (channel in ('email','sms')),
  status text not null check (status in ('opted_in','opted_out')),
  wording text,
  source text,
  ip_hash text,
  user_agent text,
  url text,
  at timestamptz not null default now()
);
create index if not exists consents_contact on consents(contact_id, at desc);

-- ── Offres ──────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  kind text not null default 'digital' check (kind in ('digital','physical')),
  image_url text,
  -- Ce que l'acheteur reçoit, en un seul endroit, refermé de lui-même au remboursement ou à la fin de l'abonnement :
  -- {"courses": [uuid de products], "whole_space": bool, "tags": [uuid], "sequences": [uuid], "files": [{"name","url"}]}
  grants jsonb not null default '{}',
  -- La commission d'affilié : {"type": "percent"|"fixed", "value": n, "recurring": bool} ; null = réglage du programme.
  commission jsonb,
  -- Combien de ventes au plus ; null : sans limite, 0 : épuisé.
  sales_limit int check (sales_limit is null or sales_limit >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists prices (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references offers(id) on delete cascade,
  label text not null default '',
  type text not null check (type in ('one_time','subscription','payment_plan')),
  amount_cents int not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  interval text check (interval in ('day','week','month','year')),
  interval_count int not null default 1 check (interval_count between 1 and 365),
  -- Paiement en plusieurs fois : le nombre total de paiements.
  installments int check (installments is null or installments between 2 and 60),
  trial_days int not null default 0 check (trial_days between 0 and 730),
  setup_fee_cents int not null default 0 check (setup_fee_cents >= 0),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check ((type = 'one_time') = (interval is null)),
  check ((type = 'payment_plan') = (installments is not null))
);
create index if not exists prices_offer on prices(offer_id, position);

create table if not exists coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{2,40}$'),
  name text not null default '',
  kind text not null check (kind in ('percent','fixed')),
  value numeric(12,2) not null check (value > 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  -- Vide : toutes les offres.
  offer_ids uuid[] not null default '{}',
  -- Sur un abonnement : la remise vaut pour chaque paiement (true) ou le premier seulement (false).
  recurring boolean not null default true,
  max_uses int check (max_uses is null or max_uses > 0),
  used int not null default 0,
  expires_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

-- ── Tunnels ─────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists funnels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,60}$'),
  goal text not null default 'custom' check (goal in ('audience','sell','webinar','custom')),
  -- {"head_code","body_code","deadline": {"days": n, "redirect_step": uuid}}
  settings jsonb not null default '{}',
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists funnel_steps (
  id uuid primary key default gen_random_uuid(),
  funnel_id uuid not null references funnels(id) on delete cascade,
  kind text not null check (kind in ('optin','sales','checkout','upsell','downsell','thankyou','page')),
  name text not null,
  slug text not null check (slug ~ '^[a-z0-9-]{1,60}$'),
  position int not null default 0,
  -- La page : {"blocks": [{"id","type",...}], "style": {...}} (src/lib/studio/pages.ts).
  page jsonb not null default '{"blocks":[]}',
  -- {"seo_title","seo_description","indexable": bool, "after_optin": "next"|"url"|"message", "redirect_url",
  --  "message", "double_optin": bool, "tags": [uuid], "sequence": uuid, "yes_step": uuid, "no_step": uuid}
  settings jsonb not null default '{}',
  published boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (funnel_id, slug)
);
create index if not exists funnel_steps_funnel on funnel_steps(funnel_id, position);

-- Ce qu'une étape vend : le ou les prix d'un bon de commande et ses bumps, l'offre d'un upsell ou d'un downsell
-- (role 'main' sur ces étapes).
create table if not exists step_prices (
  step_id uuid not null references funnel_steps(id) on delete cascade,
  price_id uuid not null references prices(id) on delete cascade,
  role text not null check (role in ('main','bump')),
  position int not null default 0,
  headline text,
  description text,
  primary key (step_id, price_id, role)
);

create table if not exists page_revisions (
  id bigint generated always as identity primary key,
  step_id uuid not null references funnel_steps(id) on delete cascade,
  page jsonb not null,
  saved_by uuid references users(id) on delete set null,
  saved_at timestamptz not null default now()
);
create index if not exists page_revisions_step on page_revisions(step_id, saved_at desc);

create table if not exists page_views (
  id bigint generated always as identity primary key,
  step_id uuid not null references funnel_steps(id) on delete cascade,
  -- Un identifiant tiré au hasard, gardé dans un cookie du site : compte les visiteurs uniques.
  visitor text not null,
  contact_id uuid references contacts(id) on delete set null,
  variant text,
  at timestamptz not null default now()
);
create index if not exists page_views_step on page_views(step_id, at);

-- ── Ventes ──────────────────────────────────────────────────────────────────────────────────────────────────
-- Le passage d'un acheteur par un bon de commande et ses upsells : garde la carte (chez le prestataire) pour le un-clic.
create table if not exists checkouts (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  funnel_id uuid references funnels(id) on delete set null,
  step_id uuid references funnel_steps(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  sale_id uuid,
  provider text not null,
  customer_ref text,
  payment_method_ref text,
  affiliate_id uuid,
  coupon_id uuid,
  status text not null default 'open' check (status in ('open','paid','closed')),
  one_click_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists sales (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  contact_id uuid not null references contacts(id) on delete restrict,
  funnel_id uuid references funnels(id) on delete set null,
  provider text not null,
  currency text not null,
  affiliate_id uuid,
  coupon_id uuid references coupons(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','paid','partially_refunded','refunded','failed')),
  -- La fin du parcours d'upsells : un seul reçu, qui liste tout.
  completed_at timestamptz,
  receipt_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sales_contact on sales(contact_id, created_at desc);
create index if not exists sales_created on sales(created_at desc);

create table if not exists sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  price_id uuid references prices(id) on delete set null,
  offer_id uuid references offers(id) on delete set null,
  role text not null check (role in ('main','bump','upsell','downsell')),
  step_id uuid references funnel_steps(id) on delete set null,
  title text not null,
  amount_cents int not null,
  discount_cents int not null default 0,
  subscription_id uuid,
  access_active boolean not null default true,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sale_items_sale on sale_items(sale_id);

create table if not exists charges (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  subscription_id uuid,
  provider_ref text unique,
  amount_cents int not null,
  refunded_cents int not null default 0,
  currency text not null,
  status text not null check (status in ('pending','succeeded','failed','refunded','partially_refunded')),
  failure text,
  kind text not null default 'initial' check (kind in ('initial','upsell','renewal','installment')),
  at timestamptz not null default now()
);
create index if not exists charges_sale on charges(sale_id);
create index if not exists charges_at on charges(at desc);

create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  sale_item_id uuid,
  contact_id uuid not null references contacts(id) on delete cascade,
  price_id uuid references prices(id) on delete set null,
  provider_ref text unique,
  status text not null check (status in ('trialing','active','past_due','canceling','canceled','completed')),
  amount_cents int not null,
  currency text not null,
  interval text not null,
  interval_count int not null default 1,
  installments_total int,
  installments_paid int not null default 0,
  current_period_end timestamptz,
  failed_attempts int not null default 0,
  next_retry_at timestamptz,
  cancel_at timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists subscriptions_due on subscriptions(status, current_period_end);
create index if not exists subscriptions_contact on subscriptions(contact_id);

-- ── E-mails et SMS ──────────────────────────────────────────────────────────────────────────────────────────
create table if not exists broadcasts (
  id uuid primary key default gen_random_uuid(),
  channel text not null default 'email' check (channel in ('email','sms')),
  subject text not null default '',
  preview text not null default '',
  body_md text not null default '',
  include_tags uuid[] not null default '{}',
  exclude_tags uuid[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','scheduled','sending','sent')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists sequences (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists sequence_steps (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid not null references sequences(id) on delete cascade,
  position int not null,
  channel text not null default 'email' check (channel in ('email','sms')),
  -- Le délai compte depuis l'envoi du message précédent (depuis l'inscription pour le premier).
  delay_minutes int not null default 0 check (delay_minutes >= 0),
  -- Heure d'envoi (HH:MM, fuseau du site) et jours permis (0 = dimanche).
  send_time text check (send_time is null or send_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  days int[] not null default '{0,1,2,3,4,5,6}',
  subject text not null default '',
  body_md text not null default '',
  active boolean not null default true
);
create index if not exists sequence_steps_seq on sequence_steps(sequence_id, position);
create table if not exists sequence_enrollments (
  sequence_id uuid not null references sequences(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  next_position int not null default 0,
  next_at timestamptz,
  last_sent_at timestamptz,
  status text not null default 'active' check (status in ('active','completed','stopped')),
  enrolled_at timestamptz not null default now(),
  primary key (sequence_id, contact_id)
);
create index if not exists sequence_enrollments_due on sequence_enrollments(status, next_at);

-- Chaque e-mail ou SMS envoyé à un contact : l'historique et les chiffres.
create table if not exists messages_out (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references contacts(id) on delete cascade,
  channel text not null check (channel in ('email','sms')),
  -- broadcast, sequence, automation, transactional
  kind text not null,
  ref_id uuid,
  subject text,
  body text,
  status text not null default 'queued' check (status in ('queued','sent','delivered','failed','skipped')),
  provider_ref text,
  error text,
  segments int,
  opened_at timestamptz,
  clicked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_out_ref on messages_out(ref_id);
create index if not exists messages_out_contact on messages_out(contact_id, created_at desc);
create unique index if not exists messages_out_provider on messages_out(provider_ref) where provider_ref is not null;

-- Les SMS reçus (réponses, STOP) : la boîte de réception.
create table if not exists messages_in (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references contacts(id) on delete cascade,
  channel text not null default 'sms',
  from_addr text not null,
  body text not null,
  provider_ref text unique,
  read_at timestamptz,
  at timestamptz not null default now()
);
create index if not exists messages_in_contact on messages_in(contact_id, at desc);

-- ── Automatisations ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists automations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  active boolean not null default false,
  -- [{"type": "tag.added", "filter": {...}}] : l'un ou l'autre suffit.
  triggers jsonb not null default '[]',
  -- Les étapes (src/lib/studio/automatisations.ts) : action, attente, si/sinon, objectif.
  steps jsonb not null default '[]',
  -- Un contact peut-il y revenir après en être sorti ?
  reentry boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references automations(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  -- Le chemin de l'étape en cours dans l'arbre des étapes.
  cursor jsonb not null default '[]',
  status text not null default 'running' check (status in ('running','waiting','done','stopped','failed')),
  resume_at timestamptz,
  log jsonb not null default '[]',
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automation_runs_due on automation_runs(status, resume_at);
create index if not exists automation_runs_contact on automation_runs(contact_id);

-- Ce qui doit se faire plus tard (e-mails de séquence, attentes, newsletters programmées, renouvellements,
-- webhooks à renvoyer). src/lib/studio/taches.ts les exécute.
create table if not exists jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null default '{}',
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  locked_until timestamptz,
  done_at timestamptz,
  error text,
  -- Une clé facultative : une seule tâche en attente par clé (replanifier la remplace au lieu d'en ajouter une).
  cle text,
  created_at timestamptz not null default now()
);
create index if not exists jobs_due on jobs(run_at) where done_at is null;
create unique index if not exists jobs_cle on jobs(cle) where done_at is null;

-- Les webhooks sortants : signés (HMAC-SHA256), renvoyés en cas d'échec.
create table if not exists webhooks (
  id uuid primary key default gen_random_uuid(),
  url text not null check (url ~ '^https://'),
  events text[] not null default '{}',
  -- Le secret de signature, chiffré (src/lib/reglages.ts, chiffrer()).
  secret_chiffre text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ── Affiliation ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists affiliates (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null unique references contacts(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9-]{3,40}$'),
  status text not null default 'active' check (status in ('pending','active','blocked')),
  payout_email text,
  created_at timestamptz not null default now()
);
create table if not exists affiliate_clicks (
  id bigint generated always as identity primary key,
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  url text,
  at timestamptz not null default now()
);
create index if not exists affiliate_clicks_aff on affiliate_clicks(affiliate_id, at desc);
create table if not exists commissions (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  sale_id uuid not null references sales(id) on delete cascade,
  charge_id uuid unique references charges(id) on delete set null,
  amount_cents int not null,
  currency text not null,
  status text not null default 'pending' check (status in ('pending','approved','paid','canceled')),
  -- La commission devient payable après le délai du programme (remboursements possibles d'ici là).
  available_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists commissions_aff on commissions(affiliate_id, status);
