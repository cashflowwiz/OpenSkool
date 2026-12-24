-- Le module Affiliation : versements, entrée dans l'espace des affiliés.

-- Un versement regroupe les commissions payées d'un coup à un affilié, dans une devise.
create table if not exists affiliate_payouts (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  amount_cents int not null,
  currency text not null,
  note text,
  paid_at timestamptz not null default now()
);
create index if not exists affiliate_payouts_aff on affiliate_payouts(affiliate_id, paid_at desc);

alter table commissions add column if not exists payout_id uuid references affiliate_payouts(id) on delete set null;
-- Le montant au moment de la vente ; amount_cents baisse avec les remboursements.
alter table commissions add column if not exists original_cents int;
-- Une correction après coup : la vente a été remboursée alors que la commission était déjà versée (montant négatif).
alter table commissions add column if not exists adjusts uuid references commissions(id) on delete cascade;
create index if not exists commissions_created on commissions(created_at desc);

-- L'espace des affiliés a sa propre porte : être affilié ne donne pas de compte dans l'espace membre.
create table if not exists affiliate_sessions (
  token_hash text primary key,
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  -- 'link' : le lien reçu par e-mail, valable une fois ; 'session' : le navigateur connecté.
  kind text not null check (kind in ('link','session')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists affiliate_sessions_aff on affiliate_sessions(affiliate_id);

-- D'où partent les clics comptés : une empreinte par visiteur et par jour, pour ne pas compter deux fois le même.
alter table affiliate_clicks add column if not exists visitor text;
create unique index if not exists affiliate_clicks_unique on affiliate_clicks(affiliate_id, visitor) where visitor is not null;

-- Avant le 24/12/2026, un affilié effacé laissait ici son adresse de versement et un lien à son nom (effacerContact, src/lib/studio/contacts.ts).
update affiliates a set status = 'blocked', payout_email = null, code = 'deleted-' || right(a.id::text, 12) from contacts k
  where k.id = a.contact_id and k.deleted_at is not null and (a.payout_email is not null or a.code not like 'deleted-%');
