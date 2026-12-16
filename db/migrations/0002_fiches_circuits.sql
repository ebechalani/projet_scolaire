-- ─────────────────────────────────────────────────────────────────────────────
-- 0002 — Fiches action, budget, circuits de validation, historique,
--        notifications et documents
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Circuits de validation (paramétrage) ─────────────────────────────────────

create table workflow_rules (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null,
  -- null = tous les types d'action
  action_type text check (action_type in ('intervention', 'evenement', 'sortie', 'voyage')),
  -- null = tous les cycles
  cycle_id    uuid,
  budget_mode text not null default 'indifferent'
              check (budget_mode in ('indifferent', 'gratuit', 'montant')),
  criterion   text check (criterion in ('cout_total', 'part_ecole')),
  currency    text,
  amount_min  numeric(14, 2),  -- borne incluse ; null = pas de minimum
  amount_max  numeric(14, 2),  -- borne exclue ; null = pas de maximum
  is_default  boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, cycle_id) references cycles (school_id, id) on delete cascade,
  check (budget_mode <> 'montant' or (criterion is not null and currency is not null)),
  check (amount_min is null or amount_max is null or amount_max > amount_min),
  check (not is_default or (action_type is null and cycle_id is null and budget_mode = 'indifferent'))
);
create unique index workflow_rules_un_defaut on workflow_rules (school_id) where is_default;

create table workflow_rule_steps (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  rule_id   uuid not null,
  position  integer not null check (position >= 1),
  -- Une étape désigne soit un rôle, soit une personne habilitée.
  role      text check (role in ('direction_cycle', 'finance', 'chef_etablissement')),
  member_id uuid,
  label     text not null,
  unique (rule_id, position),
  foreign key (school_id, rule_id) references workflow_rules (school_id, id) on delete cascade,
  foreign key (school_id, member_id) references memberships (school_id, id),
  check ((role is not null) <> (member_id is not null))
);

-- ── Fiches action ────────────────────────────────────────────────────────────

create table projects (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  school_year_id  uuid,
  organizer_id    uuid not null,
  title           text not null,
  action_type     text check (action_type in ('intervention', 'evenement', 'sortie', 'voyage')),
  status          text not null default 'brouillon'
                  check (status in ('brouillon', 'deposee', 'a_completer', 'en_revision',
                                    'validee', 'refusee', 'realisee', 'annulee')),
  start_date      date,
  end_date        date,
  start_time      time,
  end_time        time,
  -- Créneau absolu calculé dans le fuseau de l'établissement (détection des chevauchements).
  starts_at       timestamptz,
  ends_at         timestamptz,
  location        text,
  room_id         uuid,
  headcount       integer check (headcount is null or headcount >= 0),
  budget_status   text not null default 'non_renseigne'
                  check (budget_status in ('non_renseigne', 'gratuit', 'chiffre', 'inconnu')),
  -- Rubriques textuelles et champs propres au type d'action.
  details         jsonb not null default '{}',
  -- Section réservée au service financier.
  finance_notes   text,
  -- Numéro de la dernière version déposée (0 = jamais déposée).
  current_version integer not null default 0,
  revision_reason text,
  first_submitted_at timestamptz,
  validated_at    timestamptz,
  closed_at       timestamptz,
  closed_reason   text,
  archived_at     timestamptz,
  duplicated_from uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  unique (school_id, id),
  foreign key (school_id, organizer_id) references memberships (school_id, id),
  foreign key (school_id, school_year_id) references school_years (school_id, id),
  foreign key (school_id, room_id) references ref_items (school_id, id),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index projects_school_status on projects (school_id, status);
create index projects_school_dates on projects (school_id, start_date);
create index projects_organizer on projects (school_id, organizer_id);

create table project_classes (
  school_id  uuid not null references schools(id) on delete cascade,
  project_id uuid not null,
  class_id   uuid not null,
  primary key (project_id, class_id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, class_id) references classes (school_id, id)
);
create index project_classes_class on project_classes (school_id, class_id);

create table project_people (
  school_id  uuid not null references schools(id) on delete cascade,
  project_id uuid not null,
  member_id  uuid not null,
  kind       text not null check (kind in ('coorganisateur', 'accompagnateur')),
  primary key (project_id, member_id, kind),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, member_id) references memberships (school_id, id)
);
create index project_people_member on project_people (school_id, member_id);

create table budget_lines (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  project_id uuid not null,
  -- « organisateur » : besoins et estimations ; « finance » : section réservée.
  section    text not null check (section in ('organisateur', 'finance')),
  nature     text not null default 'depense' check (nature in ('depense', 'recette')),
  phase      text not null default 'previsionnel' check (phase in ('previsionnel', 'realise')),
  label      text not null,
  amount     numeric(14, 2) not null check (amount >= 0),
  currency   text not null,
  basis      text not null default 'global' check (basis in ('global', 'par_eleve')),
  payer      text not null default 'etablissement' check (payer in ('etablissement', 'familles')),
  sort       integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, currency) references currencies (school_id, code)
);
create index budget_lines_project on budget_lines (project_id);

-- Version déposée : photographie de la fiche et du circuit applicable.
create table project_versions (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  project_id   uuid not null,
  version_no   integer not null check (version_no >= 1),
  snapshot     jsonb not null,
  circuit      jsonb not null,
  submitted_by uuid not null,
  submitted_at timestamptz not null default now(),
  unique (project_id, version_no),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, submitted_by) references memberships (school_id, id)
);

create table approval_steps (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  project_id     uuid not null,
  version_no     integer not null,
  position       integer not null,
  label          text not null,
  role           text check (role in ('direction_cycle', 'finance', 'chef_etablissement')),
  member_id      uuid,
  status         text not null default 'a_venir'
                 check (status in ('a_venir', 'recue', 'en_examen', 'validee', 'complements', 'refusee')),
  -- Visa repris tel quel d'une version précédente (aucune nouvelle décision).
  carried_from   uuid references approval_steps(id),
  activated_at   timestamptz,
  opened_at      timestamptz,
  opened_by      uuid,
  decided_at     timestamptz,
  decided_by     uuid,
  decided_role   text,
  comment        text,
  last_reminder_at timestamptz,
  reminder_count integer not null default 0,
  unique (project_id, version_no, position),
  foreign key (project_id, version_no) references project_versions (project_id, version_no) on delete cascade,
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, member_id) references memberships (school_id, id),
  foreign key (school_id, decided_by) references memberships (school_id, id),
  check (role is not null or member_id is not null)
);
create index approval_steps_attente on approval_steps (school_id, status);

-- Journal du dossier (ajout seul).
create table project_events (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  project_id uuid not null,
  version_no integer,
  actor_id   uuid,
  actor_name text not null,
  actor_role text,
  kind       text not null,
  message    text,
  data       jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade
);
create index project_events_project on project_events (project_id, created_at);

create table notifications (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  recipient_id uuid not null,
  project_id   uuid,
  kind         text not null,
  title        text not null,
  body         text,
  href         text not null,
  dedupe_key   text not null,
  read_at      timestamptz,
  -- Préparé pour les relances par e-mail (deuxième livraison).
  email_status text not null default 'non_envoye'
               check (email_status in ('non_envoye', 'envoye', 'echec')),
  email_error  text,
  created_at   timestamptz not null default now(),
  unique (recipient_id, dedupe_key),
  foreign key (school_id, recipient_id) references memberships (school_id, id) on delete cascade,
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade
);
create index notifications_recipient on notifications (recipient_id, read_at, created_at desc);

-- ── Documents du dossier (circulaire, etc.) ──────────────────────────────────

create table documents (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  project_id    uuid not null,
  kind          text not null check (kind in ('circulaire', 'message_familles', 'note_personnel', 'programme')),
  title         text not null,
  content       text not null,
  origin        text not null check (origin in ('ia', 'gabarit', 'manuel')),
  ai_model      text,
  status        text not null default 'brouillon' check (status in ('brouillon', 'finalise')),
  -- Empreinte des données de la fiche utilisées lors de la rédaction.
  source_fingerprint text,
  version_no    integer not null default 1,
  created_by    uuid not null,
  updated_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, created_by) references memberships (school_id, id)
);
create index documents_project on documents (project_id);

create table document_versions (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  document_id uuid not null,
  version_no  integer not null,
  content     text not null,
  origin      text not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  unique (document_id, version_no),
  foreign key (school_id, document_id) references documents (school_id, id) on delete cascade
);
