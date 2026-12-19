-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Le module Messages (e-mails et SMS) : ce qu'il ajoute aux tables du studio (db/schema-1-studio.sql).
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

-- L'envoi unique : une clé (« broadcast:<id>:<contact> », « seq:<étape>:<contact> ») ne donne qu'un message.
alter table messages_out add column if not exists cle text;
create unique index if not exists messages_out_cle on messages_out(cle);
-- Posé juste avant l'appel au service d'envoi. Un message pris et resté en attente (serveur arrêté au milieu) est
-- peut-être parti : il n'est jamais renvoyé.
alter table messages_out add column if not exists claimed_at timestamptz;
-- Un SMS de marketing hors des heures permises attend cette date.
alter table messages_out add column if not exists hold_until timestamptz;
-- Refusé sans être parti (service en panne) : repris à cette date. Vide sur un échec définitif.
alter table messages_out add column if not exists retry_at timestamptz;
alter table messages_out add column if not exists tries int not null default 0;
alter table messages_out add column if not exists sent_at timestamptz;
-- La désinscription faite depuis ce message.
alter table messages_out add column if not exists unsubscribed_at timestamptz;
create index if not exists messages_out_attente on messages_out(ref_id, id) where status = 'queued';
create index if not exists messages_out_canal on messages_out(channel, created_at desc);

-- Les clics, une ligne par message et par lien.
create table if not exists message_clicks (
  message_id uuid not null references messages_out(id) on delete cascade,
  url_hash text not null,
  url text not null,
  at timestamptz not null default now(),
  primary key (message_id, url_hash)
);

alter table broadcasts add column if not exists started_at timestamptz;
-- Le nombre de personnes retenues au départ de l'envoi.
alter table broadcasts add column if not exists recipients int;
-- Pourquoi l'envoi est en pause ou revenu en brouillon.
alter table broadcasts add column if not exists error text;

-- L'arrêt à l'achat : les offres visées ; aucune offre choisie : n'importe quel achat.
alter table sequences add column if not exists stop_on_purchase boolean not null default false;
alter table sequences add column if not exists stop_offers uuid[] not null default '{}';

alter table sequence_steps add column if not exists preview text not null default '';
alter table sequence_steps add column if not exists created_at timestamptz not null default now();

-- Les étapes déjà passées par ce contact (reçues, ou coupées quand il est passé devant) : elles ne reviennent jamais,
-- même après un changement d'ordre.
alter table sequence_enrollments add column if not exists done_steps uuid[] not null default '{}';
alter table sequence_enrollments add column if not exists next_step_id uuid;
-- Le moment d'où compte le délai de l'étape suivante.
alter table sequence_enrollments add column if not exists base_at timestamptz;
alter table sequence_enrollments add column if not exists completed_at timestamptz;

-- Le lien court d'arrêt des SMS (/e/s/<code>), pour un expéditeur qui ne reçoit pas de réponse.
create table if not exists sms_codes (
  code text primary key,
  contact_id uuid not null unique references contacts(id) on delete cascade
);
