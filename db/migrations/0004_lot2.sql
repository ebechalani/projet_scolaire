-- ─────────────────────────────────────────────────────────────────────────────
-- 0004 — Deuxième lot : tâches collaboratives, pièces jointes, périodes
--        sensibles ou bloquées, vie scolaire, envoi des notifications par e-mail
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Tâches collaboratives ────────────────────────────────────────────────────

create table tasks (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  project_id   uuid not null,
  title        text not null,
  description  text,
  assignee_id  uuid,
  -- Rôle suggéré tant qu'aucune personne n'est désignée.
  suggested_role text check (suggested_role in ('admin', 'enseignant', 'direction_cycle', 'finance',
                                                'chef_etablissement', 'vie_scolaire', 'communication')),
  validator_id uuid,
  due_date     date,
  status       text not null default 'a_faire'
               check (status in ('a_faire', 'en_cours', 'a_verifier', 'terminee')),
  -- « ia », « regles » et « modele » : proposition relue puis acceptée par un humain.
  origin       text not null default 'manuelle' check (origin in ('manuelle', 'ia', 'regles', 'modele')),
  sort         integer not null default 0,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  completed_at timestamptz,
  completed_by uuid,
  -- Échéance pour laquelle le retard a déjà été signalé (évite les doublons).
  overdue_notified_for date,
  unique (school_id, id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, assignee_id) references memberships (school_id, id),
  foreign key (school_id, validator_id) references memberships (school_id, id),
  foreign key (school_id, created_by) references memberships (school_id, id),
  check (validator_id is null or assignee_id is null or validator_id <> assignee_id)
);
create index tasks_project on tasks (project_id, sort, created_at);
create index tasks_assignee on tasks (school_id, assignee_id, status);
create index tasks_validator on tasks (school_id, validator_id, status);

-- Commentaires d'une tâche (ajout seul).
create table task_comments (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  task_id     uuid not null,
  author_id   uuid not null,
  author_name text not null,
  body        text not null,
  created_at  timestamptz not null default now(),
  foreign key (school_id, task_id) references tasks (school_id, id) on delete cascade,
  foreign key (school_id, author_id) references memberships (school_id, id)
);
create index task_comments_task on task_comments (task_id, created_at);

-- Modèles de tâches de l'établissement : toujours relus avant affectation.
create table task_templates (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  -- null = tous les types d'action
  action_type text check (action_type in ('intervention', 'evenement', 'sortie', 'voyage')),
  title       text not null,
  description text,
  -- Nombre de jours avant le début de l'action (négatif = après).
  days_before integer check (days_before between -365 and 365),
  suggested_role text check (suggested_role in ('admin', 'enseignant', 'direction_cycle', 'finance',
                                                'chef_etablissement', 'vie_scolaire', 'communication')),
  active      boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now()
);

-- ── Pièces jointes (stockage privé dans la base, derrière l'isolation) ───────

create table attachments (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  project_id  uuid not null,
  label       text,
  filename    text not null,
  mime        text not null,
  size_bytes  integer not null check (size_bytes > 0),
  sha256      text not null,
  data        bytea not null,
  uploaded_by uuid not null,
  uploaded_by_name text not null,
  uploaded_at timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, uploaded_by) references memberships (school_id, id)
);
create index attachments_project on attachments (project_id, uploaded_at);

-- ── Périodes sensibles ou bloquées ───────────────────────────────────────────

create table calendar_periods (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  label        text not null,
  -- « sensible » : alerte, le dépôt reste possible ; « bloquee » : dépôt empêché.
  kind         text not null check (kind in ('sensible', 'bloquee')),
  start_date   date not null,
  end_date     date not null,
  reason       text not null,
  -- Vide = toute l'école / tous les types d'action.
  level_ids    uuid[] not null default '{}',
  action_types text[] not null default '{}'
               check (action_types <@ array['intervention', 'evenement', 'sortie', 'voyage']::text[]),
  created_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (school_id, id),
  check (end_date >= start_date)
);
create index calendar_periods_dates on calendar_periods (school_id, start_date, end_date);

-- Dérogations nominatives : accordées et tracées par l'administration.
create table calendar_period_exceptions (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  period_id       uuid not null,
  member_id       uuid not null,
  reason          text not null,
  granted_by      uuid not null,
  granted_by_name text not null,
  granted_at      timestamptz not null default now(),
  unique (period_id, member_id),
  foreign key (school_id, period_id) references calendar_periods (school_id, id) on delete cascade,
  foreign key (school_id, member_id) references memberships (school_id, id) on delete cascade
);

-- ── Vie scolaire : suivi des cours perturbés ─────────────────────────────────
-- Les cours perturbés sont saisis dans la fiche (colonne « details »). Cette
-- table ne garde que le traitement humain de chaque ligne. « signature »
-- identifie le contenu traité : si la ligne change, le traitement est à refaire.

create table disruption_handlings (
  school_id       uuid not null references schools(id) on delete cascade,
  project_id      uuid not null,
  disruption_id   uuid not null,
  signature       text not null,
  status          text not null check (status in ('remplacement_prevu', 'sans_remplacement', 'pris_en_compte')),
  note            text,
  handled_by      uuid not null,
  handled_by_name text not null,
  handled_at      timestamptz not null default now(),
  primary key (project_id, disruption_id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, handled_by) references memberships (school_id, id)
);

-- ── Notifications par e-mail ─────────────────────────────────────────────────

alter table schools
  add column email_enabled boolean not null default false,
  -- Dernier jour où les contrôles quotidiens (retards) ont tourné.
  add column daily_run_on date;

alter table memberships
  add column email_notifications boolean not null default true;

alter table notifications drop constraint notifications_email_status_check;
alter table notifications
  add constraint notifications_email_status_check
      check (email_status in ('non_envoye', 'en_attente', 'envoye', 'echec')),
  add column email_attempts integer not null default 0,
  add column email_sent_at timestamptz;
create index notifications_email_attente on notifications (school_id, email_status)
  where email_status in ('en_attente', 'echec');

-- ── Droits et isolation ──────────────────────────────────────────────────────

grant select, insert, update, delete on
  tasks, task_comments, task_templates, attachments, calendar_periods,
  calendar_period_exceptions, disruption_handlings to ps_app;
revoke update, delete on task_comments from ps_app;

do $$
declare
  t text;
begin
  foreach t in array array[
    'tasks', 'task_comments', 'task_templates', 'attachments', 'calendar_periods',
    'calendar_period_exceptions', 'disruption_handlings'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy isolation_etablissement on %I for all to ps_app
         using (school_id = app.school_id())
         with check (school_id = app.school_id())', t);
  end loop;
end $$;
