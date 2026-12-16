-- ─────────────────────────────────────────────────────────────────────────────
-- 0001 — Socle : rôle applicatif, contexte de requête, plateforme, référentiels
-- ─────────────────────────────────────────────────────────────────────────────
-- L'application ne lit et n'écrit qu'à travers le rôle restreint « ps_app ».
-- Chaque transaction fixe trois paramètres : app.user_id, app.school_id et,
-- le cas échéant, app.platform_admin / app.system. Les politiques RLS s'appuient
-- dessus : une donnée métier n'est visible que si son établissement est
-- l'établissement actif de la transaction.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ps_app') then
    create role ps_app nologin;
  end if;
end $$;

grant ps_app to current_user;

create schema if not exists app;
grant usage on schema app to ps_app;

create or replace function app.school_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.school_id', true), '')::uuid $$;

create or replace function app.user_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create or replace function app.is_platform_admin() returns boolean
  language sql stable
  as $$ select coalesce(current_setting('app.platform_admin', true), '') = 'on' $$;

-- Mode « système » : réservé à l'authentification (sessions, rattachement des
-- invitations). Il n'ouvre AUCUN accès aux tables métier des établissements.
create or replace function app.is_system() returns boolean
  language sql stable
  as $$ select coalesce(current_setting('app.system', true), '') = 'on' $$;

grant execute on all functions in schema app to ps_app;

-- ── Plateforme ───────────────────────────────────────────────────────────────

create table users (
  id            uuid primary key default gen_random_uuid(),
  ms_tenant_id  text not null,
  ms_object_id  text not null,
  email         text not null,
  display_name  text not null,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz,
  unique (ms_tenant_id, ms_object_id)
);

create table school_requests (
  id                 uuid primary key default gen_random_uuid(),
  requester_user_id  uuid not null references users(id),
  ms_tenant_id       text not null,
  school_name        text not null,
  contact_email      text not null,
  contact_phone      text,
  address            text,
  requester_function text not null,
  timezone           text not null,
  status             text not null default 'en_attente'
                     check (status in ('en_attente', 'complement_demande', 'approuvee', 'refusee')),
  decision_reason    text,
  decided_by         uuid references users(id),
  decided_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Une seule demande ouverte par personne.
create unique index school_requests_une_ouverte
  on school_requests (requester_user_id)
  where status in ('en_attente', 'complement_demande');

create table school_request_events (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references school_requests(id) on delete cascade,
  actor_user_id uuid not null references users(id),
  kind          text not null check (kind in ('depot', 'complement_demande', 'reponse', 'approbation', 'refus')),
  message       text,
  created_at    timestamptz not null default now()
);

create table schools (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  status              text not null default 'active' check (status in ('active', 'suspendue')),
  timezone            text not null default 'Asia/Beirut',
  ms_tenant_id        text not null,
  contact_email       text,
  contact_phone       text,
  address             text,
  brand_color         text not null default '#1d4ed8',
  logo_data           bytea,
  logo_mime           text,
  reminder_delay_days integer not null default 3 check (reminder_delay_days between 0 and 60),
  -- Une demande ne peut donner naissance qu'à un seul établissement.
  request_id          uuid unique references school_requests(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table memberships (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  user_id      uuid references users(id),
  email        text not null check (email = lower(email)),
  display_name text not null,
  roles        text[] not null default '{}'
               check (roles <@ array['admin', 'enseignant', 'direction_cycle', 'finance',
                                     'chef_etablissement', 'vie_scolaire', 'communication']::text[]),
  -- Pour la direction de cycle : cycles suivis (vide = tous les cycles).
  cycle_ids    uuid[] not null default '{}',
  status       text not null default 'invite' check (status in ('invite', 'actif', 'desactive')),
  invited_by   uuid references users(id),
  created_at   timestamptz not null default now(),
  activated_at timestamptz,
  updated_at   timestamptz not null default now(),
  unique (school_id, email),
  unique (school_id, id)
);

create unique index memberships_un_compte_par_ecole
  on memberships (school_id, user_id) where user_id is not null;
create index memberships_user on memberships (user_id);

create table sessions (
  id               uuid primary key default gen_random_uuid(),
  token_hash       text not null unique,
  user_id          uuid not null references users(id) on delete cascade,
  active_school_id uuid references schools(id) on delete set null,
  created_at       timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  expires_at       timestamptz not null
);
create index sessions_user on sessions (user_id);

create table audit_log (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid references schools(id) on delete cascade,
  actor_user_id uuid references users(id),
  action        text not null,
  target_type   text,
  target_id     text,
  data          jsonb not null default '{}',
  created_at    timestamptz not null default now()
);
create index audit_log_school on audit_log (school_id, created_at desc);

-- ── Référentiels de l'établissement ──────────────────────────────────────────

create table school_years (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  label      text not null,
  start_date date not null,
  end_date   date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date > start_date),
  unique (school_id, label),
  unique (school_id, id)
);
create unique index school_years_une_courante on school_years (school_id) where is_current;

create table cycles (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name      text not null,
  sort      integer not null default 0,
  unique (school_id, name),
  unique (school_id, id)
);

create table levels (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  cycle_id  uuid not null,
  name      text not null,
  sort      integer not null default 0,
  unique (school_id, name),
  unique (school_id, id),
  foreign key (school_id, cycle_id) references cycles (school_id, id) on delete cascade
);

create table classes (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  level_id  uuid not null,
  name      text not null,
  active    boolean not null default true,
  sort      integer not null default 0,
  unique (school_id, name),
  unique (school_id, id),
  foreign key (school_id, level_id) references levels (school_id, id) on delete cascade
);

-- Listes simples paramétrables : disciplines, axes du projet d'établissement,
-- parcours éducatifs, salles réservables.
create table ref_items (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  kind        text not null check (kind in ('discipline', 'axe', 'parcours', 'salle')),
  label       text not null,
  description text,
  active      boolean not null default true,
  sort        integer not null default 0,
  unique (school_id, kind, label),
  unique (school_id, id)
);

create table currencies (
  school_id uuid not null references schools(id) on delete cascade,
  code      text not null check (code ~ '^[A-Z]{3}$'),
  label     text not null,
  active    boolean not null default true,
  sort      integer not null default 0,
  primary key (school_id, code)
);
