-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Le module Reprise (src/lib/studio/reprise/) : quitter systeme.io avec son compte. Un passage lit tout le compte, montre
-- ce qui va suivre, attend le oui de la personne, puis écrit.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

create table if not exists imports (
  id uuid primary key default gen_random_uuid(),
  -- reading : on lit le compte ; ready : l'aperçu attend un oui ; writing : on écrit ici ; done ; stopped (arrêté par la
  -- personne, ou par une clé refusée).
  status text not null default 'reading' check (status in ('reading','ready','writing','done','stopped')),
  -- {"chapters": ["contacts",…], "agreed_emails": bool, "agreed_pages": bool}
  choices jsonb not null default '{}',
  -- Où en est le travail : {"phase": 2, "apres": "123", …} (Curseur, src/lib/studio/reprise/base.ts).
  cursor jsonb not null default '{}',
  -- Ce qui l'a arrêté : un code (ARRETS, src/lib/studio/reprise/phrases.ts).
  error text,
  -- systeme.io limite les demandes par minute : on reprend à cette heure.
  resume_at timestamptz,
  started_at timestamptz not null default now(),
  confirmed_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
-- Un seul passage à la fois.
create unique index if not exists imports_en_cours on imports ((true)) where status in ('reading','ready','writing');

-- Chaque élément lu, et ce qu'il est devenu ici. La paire (genre, identifiant chez systeme.io) est unique : relancer la
-- reprise retrouve l'élément au lieu d'en créer un second.
create table if not exists import_items (
  kind text not null,
  remote_id text not null,
  -- Le dernier passage qui l'a vu.
  import_id uuid not null references imports(id),
  position int not null default 0,
  parent_id text,
  name text not null default '',
  -- L'élément déjà traduit pour nos tables ; effacé une fois écrit.
  data jsonb,
  local_id uuid,
  -- read : lu, pas encore écrit ; done : créé ; kept : il était déjà là ; skipped : pas repris (notes dit pourquoi).
  state text not null default 'read' check (state in ('read','done','kept','skipped')),
  -- Ce qui n'a pas suivi : [{"c": code, "v": détail}] (src/lib/studio/reprise/phrases.ts).
  notes jsonb not null default '[]',
  -- Ce qui a déjà été repris de cet élément. Au passage suivant, seul ce qui a changé là-bas depuis est appliqué : une
  -- personne désinscrite là-bas, puis réinscrite ici, le reste.
  applied jsonb,
  primary key (kind, remote_id)
);
create index if not exists import_items_passage on import_items(import_id, kind, state, position);
create index if not exists import_items_parent on import_items(kind, parent_id);
