-- Schéma de l'espace membre. Idempotent : il se rejoue sans rien casser (au démarrage quand il change,
-- ou par npm run db:migrate). Toute lecture et toute écriture passent par le serveur : aucune clé de base
-- ne va au navigateur.
-- Pour faire évoluer une base déjà en service : ajouter en fin de fichier des « alter table … add column
-- if not exists … », jamais modifier une ligne « create table » existante.

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text,
  prenom text,
  nom text,
  photo bytea,
  photo_maj timestamptz,
  liens jsonb not null default '[]',
  lieux jsonb not null default '[]',
  -- Le formateur (créé par l'installation). ADMIN_EMAILS peut en désigner d'autres.
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  email_notifications boolean not null default true,
  unsubscribe_token text not null unique
);

-- Jetons de connexion : seule leur empreinte SHA-256 est stockée. Un lien et un code à 6 chiffres
-- par demande, à usage unique, avec un nombre d'essais compté pour le code.
create table if not exists login_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists login_tokens_user on login_tokens(user_id, created_at desc);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text
);
create index if not exists sessions_user on sessions(user_id);

create table if not exists rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

-- Le contenu : formation > sections > leçons.
-- payment_ref : l'identifiant, chez le moyen de paiement, du produit ou du prix qui ouvre la formation
-- (Whop : prod_… ou plan_… ; Stripe : prod_… ou price_…).
create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,60}$'),
  title text not null,
  description text not null default '',
  cover_url text,
  payment_ref text unique,
  buy_url text,
  position int not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists sections (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  title text not null,
  position int not null default 0
);
create index if not exists sections_product on sections(product_id, position);

create table if not exists lessons (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  title text not null,
  video_url text,
  body_md text not null default '',
  is_free_preview boolean not null default false,
  position int not null default 0,
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, slug)
);
create index if not exists lessons_section on lessons(section_id, position);

-- Un produit de paiement qui ouvre tout l'espace, formations ajoutées plus tard comprises.
create table if not exists acces_global (
  product_uuid text primary key,
  titre text not null,
  buy_url text
);

-- Les achats, tels que les moyens de paiement les décrivent (src/lib/paiements). Une commande par abonnement
-- ou par achat unique. L'accès se lit dans order_items.is_fulfillable, jamais dans les métadonnées du paiement.
-- provider : whop, stripe, ou manuel (accès offert depuis l'admin).
create table if not exists orders (
  uuid text primary key,
  provider text not null default 'manuel',
  user_id uuid references users(id) on delete set null,
  email text not null,
  mode text,
  interval text,
  subscription_status text,
  current_period_ends_at date,
  amount_excl_tax numeric(12,2),
  currency text,
  first_paid_at timestamptz,
  access_granted_at timestamptz,
  access_revoked_at timestamptz,
  deleted_at timestamptz,
  customer_order_url text,
  manage_url text,
  customer_ref text,
  remote_created_at timestamptz,
  remote_updated_at timestamptz,
  ended_at timestamptz,
  synced_at timestamptz not null default now()
);
create index if not exists orders_user on orders(user_id);
create index if not exists orders_email on orders(email);

create table if not exists order_items (
  order_uuid text not null references orders(uuid) on delete cascade,
  item_id bigint not null,
  product_uuid text,
  offer_uuid text,
  title text,
  is_fulfillable boolean not null default false,
  primary key (order_uuid, item_id)
);
create index if not exists order_items_product on order_items(product_uuid);

create table if not exists payments (
  uuid text primary key,
  order_uuid text not null references orders(uuid) on delete cascade,
  status text,
  paid_at timestamptz,
  amount_excl_tax numeric(12,2),
  amount_incl_tax numeric(12,2),
  refunded_amount_excl_tax numeric(12,2),
  currency text,
  receipt_url text
);
create index if not exists payments_order on payments(order_uuid);
create index if not exists payments_paid on payments(paid_at);

-- Les événements de paiement déjà traités (déduplication), par empreinte.
create table if not exists webhook_events (
  id text primary key,
  event text,
  order_uuid text,
  received_at timestamptz not null default now(),
  result text
);

-- Le suivi.
create table if not exists progress (
  user_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table if not exists lesson_views (
  user_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  last_viewed_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
create index if not exists lesson_views_recent on lesson_views(user_id, last_viewed_at desc);

-- La part de la vidéo d'une leçon qu'un membre a regardée : la vidéo est coupée en 100 tranches, et chaque tranche
-- vue en lecture continue (pas en sautant) passe à 1. Rejouer une tranche ne la compte pas deux fois.
create table if not exists video_vues (
  user_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  tranches text not null default repeat('0', 100) check (char_length(tranches) = 100 and tranches ~ '^[01]+$'),
  duree int,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table if not exists lesson_votes (
  user_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  primary key (user_id, lesson_id)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  parent_id uuid references comments(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  hidden_at timestamptz
);
create index if not exists comments_lesson on comments(lesson_id, created_at);
create index if not exists comments_recent on comments(created_at desc);

create table if not exists comment_votes (
  user_id uuid not null references users(id) on delete cascade,
  comment_id uuid not null references comments(id) on delete cascade,
  primary key (user_id, comment_id)
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user on notifications(user_id, created_at desc);

-- Les encarts de l'accueil (un appel, une autre offre), avec une photo facultative.
create table if not exists ctas (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  button_label text not null,
  url text not null,
  image_url text,
  position int not null default 0,
  active boolean not null default true
);

-- Ce que font les administrateurs.
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  target text,
  at timestamptz not null default now()
);

-- Repères et réglages publics de la base : version du schéma, installation, marque, page de vente, pixels.
create table if not exists meta (
  cle text primary key,
  valeur text not null
);

-- Réglages secrets saisis dans l'admin (secrets des webhooks, clés d'API), chiffrés par REGLAGES_CLE (AES-256-GCM).
create table if not exists reglages (
  cle text primary key,
  valeur_chiffree text not null,
  modifie_le timestamptz not null default now()
);

-- Les fichiers déposés dans l'admin (logo de la marque).
create table if not exists fichiers (
  cle text primary key,
  type text not null,
  contenu bytea not null,
  maj timestamptz not null default now()
);

-- Les sessions de chaque membre, au sens des visites : une session s'arrête après 30 minutes sans activité.
-- Les adresses IP ne sont gardées que par empreinte : on les compte, on ne les lit pas.
create table if not exists visites (
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  debut timestamptz not null default now(),
  fin timestamptz not null default now()
);
create index if not exists visites_user on visites(user_id, fin desc);
create table if not exists user_ips (
  user_id uuid not null references users(id) on delete cascade,
  ip_hash text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, ip_hash)
);

-- La Communauté : publications, réponses, pouces, catégories, pièces jointes, sondages.
-- Une publication d'un membre qui porte un lien, une vidéo ou une pièce jointe attend la validation du
-- formateur (statut 'en_attente') avant d'être vue des autres membres.
create table if not exists communaute_categories (
  id uuid primary key default gen_random_uuid(),
  nom text not null unique check (char_length(nom) between 1 and 40),
  position int not null default 0
);
insert into communaute_categories (nom, position)
  select x.nom, x.position from (values ('Announcements', 0), ('Introductions', 1), ('Wins', 2), ('Discussions', 3), ('Questions', 4)) as x(nom, position)
  where not exists (select 1 from meta where cle = 'communaute_categories')
on conflict (nom) do nothing;
insert into meta (cle, valeur) values ('communaute_categories', '1') on conflict (cle) do nothing;

create table if not exists discussions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  titre text not null check (char_length(titre) between 1 and 160),
  corps text not null default '' check (char_length(corps) <= 5000),
  categorie_id uuid references communaute_categories(id) on delete set null,
  video_url text,
  gif_url text,
  statut text not null default 'publiee',
  epinglee boolean not null default false,
  created_at timestamptz not null default now(),
  activite_at timestamptz not null default now(),
  deleted_at timestamptz,
  hidden_at timestamptz
);
create index if not exists discussions_activite on discussions(activite_at desc);
create index if not exists discussions_statut on discussions(statut);

create table if not exists discussion_reponses (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references discussions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  corps text not null check (char_length(corps) between 1 and 3000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  hidden_at timestamptz
);
create index if not exists discussion_reponses_fil on discussion_reponses(discussion_id, created_at);

-- Un pouce sur une publication ou sur une réponse (cible = l'identifiant de l'une ou de l'autre).
create table if not exists communaute_votes (
  user_id uuid not null references users(id) on delete cascade,
  cible uuid not null,
  primary key (user_id, cible)
);
create index if not exists communaute_votes_cible on communaute_votes(cible);

create table if not exists communaute_pieces (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references discussions(id) on delete cascade,
  nom text not null,
  type text not null,
  taille int not null,
  contenu bytea not null,
  position int not null default 0
);
create index if not exists communaute_pieces_discussion on communaute_pieces(discussion_id, position);

create table if not exists sondage_options (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references discussions(id) on delete cascade,
  texte text not null check (char_length(texte) between 1 and 120),
  position int not null default 0
);
create index if not exists sondage_options_discussion on sondage_options(discussion_id, position);

create table if not exists sondage_votes (
  user_id uuid not null references users(id) on delete cascade,
  discussion_id uuid not null references discussions(id) on delete cascade,
  option_id uuid not null references sondage_options(id) on delete cascade,
  primary key (user_id, discussion_id)
);

-- Les images envoyées depuis l'admin (couverture d'une formation, fond d'un encart) : réduites en WebP dans le
-- navigateur, gardées en base, servies par /api/image/<id> aux membres connectés, et à tous quand la page de vente ou une
-- offre les montre.
create table if not exists images (
  id uuid primary key default gen_random_uuid(),
  contenu bytea not null,
  type text not null,
  created_at timestamptz not null default now()
);

-- Le trafic de la page de vente, compté par le serveur : un visiteur par jour et par page, reconnu par une empreinte
-- salée de son adresse IP et de son navigateur (jamais l'IP elle-même), robots écartés.
create table if not exists trafic (
  jour date not null,
  page text not null,
  visiteur text not null,
  vues int not null default 1,
  primary key (jour, page, visiteur)
);

-- Les liens d'invitation : un lien que le formateur partage, qui ouvre gratuitement tout l'espace ou une formation,
-- pour toujours ou pour un nombre de jours, à un nombre limité de personnes ou non, jusqu'à une date ou non.
-- Le jeton est gardé par empreinte (pour le retrouver) et chiffré par REGLAGES_CLE (pour remontrer le lien).
create table if not exists invitations (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  jeton_hash text not null unique,
  jeton_chiffre text not null,
  cible text not null,
  titre text not null,
  duree_jours int,
  places int,
  utilisations int not null default 0,
  expire_le timestamptz,
  actif boolean not null default true,
  cree_par uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists invitation_usages (
  invitation_id uuid not null references invitations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  order_uuid text,
  at timestamptz not null default now(),
  primary key (invitation_id, user_id)
);
-- Un accès offert pour un temps (invitation de N jours) se ferme tout seul à cette date.
alter table orders add column if not exists expires_at timestamptz;

-- Un abonné en cours d'annulation garde l'accès jusqu'au dernier jour payé : orders.expires_at porte cette date (la même
-- colonne que pour un accès offert à durée limitée), et l'accès se ferme seul une fois passée (src/lib/acces-echus.ts).
update orders set expires_at = current_period_ends_at::timestamptz + interval '1 day' - interval '1 second'
 where mode = 'subscription' and subscription_status = 'canceling' and expires_at is null and current_period_ends_at is not null;

-- Les messages privés entre deux membres (comme le chat de Skool). Une conversation par paire de membres, rangée
-- avec a < b ; chacun garde la date de sa dernière lecture, qui compte les non-lus.
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  a uuid not null references users(id) on delete cascade,
  b uuid not null references users(id) on delete cascade,
  a_lu_at timestamptz,
  b_lu_at timestamptz,
  dernier_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (a < b),
  unique (a, b)
);
create index if not exists conversations_a on conversations(a, dernier_at desc);
create index if not exists conversations_b on conversations(b, dernier_at desc);
create table if not exists messages_prives (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  corps text not null check (char_length(corps) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists messages_prives_fil on messages_prives(conversation_id, created_at);

-- Les points (comme chez Skool : un pouce reçu d'un autre membre = un point) se comptent par période, d'où la date de
-- chaque pouce. Les pouces donnés avant cet ajout prennent la date de la mise à jour.
alter table communaute_votes add column if not exists created_at timestamptz not null default now();
alter table comment_votes add column if not exists created_at timestamptz not null default now();
