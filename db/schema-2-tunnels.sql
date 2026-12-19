-- Ce que le module Tunnels ajoute au studio (db/schema-1-studio.sql).

-- Le brouillon d'une page : gardé tout seul pendant l'édition, mis en ligne par « Save » (funnel_steps.page).
alter table funnel_steps add column if not exists draft jsonb;
alter table funnel_steps add column if not exists draft_at timestamptz;

-- Les images déposées dans une page de tunnel : les seules servies sans connexion, par /f/media/<id>.<format>.
create table if not exists funnel_images (
  image_id uuid primary key references images(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Le premier passage d'un visiteur (compte à rebours, offre à durée limitée) et les chiffres par étape.
create index if not exists page_views_visitor on page_views(visitor, step_id);
create index if not exists page_views_contact on page_views(contact_id) where contact_id is not null;
create index if not exists events_inscriptions on events ((data->>'funnel_id'), at) where type = 'form.submitted';
create index if not exists sales_funnel on sales(funnel_id, created_at);
create index if not exists sale_items_step on sale_items(step_id);
