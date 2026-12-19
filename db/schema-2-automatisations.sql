-- ── Automatisations et webhooks sortants : ce que le module ajoute à db/schema-1-studio.sql ─────────────────

-- Monte à chaque enregistrement du fil : deux onglets ouverts ne s'écrasent pas.
alter table automations add column if not exists version int not null default 1;

-- automation_runs.cursor : {"step": l'étape où se trouve le contact, "next": les étapes qui la suivaient}. « next » sert
-- quand l'étape a été supprimée entre-temps : le contact reprend à la première qui existe encore.
-- Ce qu'attend le passage, copié au moment où l'attente commence : la modifier ensuite ne change que les suivants.
alter table automation_runs add column if not exists attente jsonb;
-- L'événement qui a mis fin à l'attente, et l'objectif atteint (l'étape où sauter) : posés par l'écoute, lus par le moteur.
alter table automation_runs add column if not exists recu bigint;
alter table automation_runs add column if not exists saut text;
-- L'événement qui a fait entrer le contact, et le passage qui l'a provoqué (pour couper les boucles).
alter table automation_runs add column if not exists event_id bigint;
alter table automation_runs add column if not exists origine uuid;
alter table automation_runs add column if not exists ended_at timestamptz;
alter table automation_runs add column if not exists raison text;
-- Un essai lancé depuis l'éditeur : les attentes sont sautées, il ne compte pas dans les chiffres.
alter table automation_runs add column if not exists essai boolean not null default false;
-- Un seul exécutant à la fois par passage.
alter table automation_runs add column if not exists verrou timestamptz;
alter table automation_runs add column if not exists essais int not null default 0;

-- Un contact n'est qu'une fois à la fois dans une automatisation ; un événement ne l'y fait entrer qu'une fois.
create unique index if not exists automation_runs_en_cours on automation_runs(automation_id, contact_id)
  where status in ('running','waiting') and not essai;
create unique index if not exists automation_runs_evenement on automation_runs(automation_id, event_id) where event_id is not null;
create index if not exists automation_runs_liste on automation_runs(automation_id, status, started_at desc);

-- Chaque étape exécutée, une seule fois par passage : la clé primaire en est la garantie.
create table if not exists automation_run_steps (
  run_id uuid not null references automation_runs(id) on delete cascade,
  step_id text not null,
  type text not null,
  status text not null default 'started' check (status in ('started','waiting','retrying','done','skipped','failed')),
  -- {"message_id", "branch": "yes"|"no", "by": "time"|"event"|"timeout"|"goal"|"test", "reason"}
  result jsonb not null default '{}',
  attempts int not null default 1,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (run_id, step_id)
);

-- Chaque envoi à un webhook : un événement n'y part qu'une fois, les reprises montent attempts.
create table if not exists webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  webhook_id uuid not null references webhooks(id) on delete cascade,
  event_id bigint,
  type text not null,
  status text not null default 'pending' check (status in ('pending','retrying','delivered','failed')),
  attempts int not null default 0,
  http_status int,
  error text,
  created_at timestamptz not null default now(),
  last_at timestamptz,
  unique (webhook_id, event_id)
);
create index if not exists webhook_deliveries_liste on webhook_deliveries(webhook_id, created_at desc);
