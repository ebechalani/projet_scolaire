-- ─────────────────────────────────────────────────────────────────────────────
-- 0007 — Troisième lot : bilan, médiathèque privée, demandes au service
--        communication, recherche dans les archives, duplication
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Bilan de l'action (court et facultatif) ──────────────────────────────────

create table project_reviews (
  school_id        uuid not null references schools(id) on delete cascade,
  project_id       uuid primary key,
  -- Nombre d'élèves ayant réellement participé (jamais de liste nominative).
  participants     integer check (participants is null or participants between 0 and 100000),
  indicator_label  text,
  indicator_target text,
  indicator_result text,
  observations     text,
  improvements     text,
  updated_by       uuid not null,
  updated_by_name  text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, updated_by) references memberships (school_id, id)
);

-- Une pièce peut être le compte rendu de la formation liée au projet.
alter table attachments
  add column category text not null default 'piece'
      check (category in ('piece', 'compte_rendu_formation'));

-- ── Médiathèque privée ───────────────────────────────────────────────────────
-- Un média est PRIVÉ tant qu'une personne de l'équipe n'a pas déclaré
-- explicitement les droits de diffusion, canal par canal.

create table media (
  id               uuid primary key default gen_random_uuid(),
  school_id        uuid not null references schools(id) on delete cascade,
  project_id       uuid not null,
  kind             text not null check (kind in ('photo', 'support')),
  filename         text not null,
  mime             text not null,
  size_bytes       integer not null check (size_bytes > 0),
  sha256           text not null,
  data             bytea not null,
  caption          text,
  rights_status    text not null default 'prive' check (rights_status in ('prive', 'autorise')),
  rights_channels  text[] not null default '{}'
                   check (rights_channels <@ array['site', 'reseaux', 'lettre', 'affichage', 'presse']::text[]),
  rights_basis     text check (rights_basis in ('sans_eleve', 'autorisations_verifiees')),
  rights_by        uuid,
  rights_by_name   text,
  rights_at        timestamptz,
  uploaded_by      uuid not null,
  uploaded_by_name text not null,
  uploaded_at      timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, uploaded_by) references memberships (school_id, id),
  foreign key (school_id, rights_by) references memberships (school_id, id),
  check (rights_status = 'prive'
         or (cardinality(rights_channels) > 0 and rights_basis is not null and rights_by is not null and rights_at is not null))
);
create index media_project on media (project_id, uploaded_at);

-- ── Demandes adressées au service communication ──────────────────────────────

create table communication_requests (
  id                 uuid primary key default gen_random_uuid(),
  school_id          uuid not null references schools(id) on delete cascade,
  project_id         uuid not null,
  title              text not null,
  -- Texte proposé par l'équipe du projet.
  body               text not null,
  -- Canaux de diffusion souhaités.
  channels           text[] not null
                     check (cardinality(channels) > 0
                            and channels <@ array['site', 'reseaux', 'lettre', 'affichage', 'presse']::text[]),
  due_date           date,
  status             text not null default 'a_preparer' check (status in ('a_preparer', 'pret', 'publie')),
  -- Réservé au service communication.
  final_text         text,
  comm_note          text,
  handled_by         uuid,
  handled_by_name    text,
  handled_at         timestamptz,
  published_channels text[] not null default '{}'
                     check (published_channels <@ array['site', 'reseaux', 'lettre', 'affichage', 'presse']::text[]),
  publication_ref    text,
  published_by       uuid,
  published_by_name  text,
  published_at       timestamptz,
  requested_by       uuid not null,
  requested_by_name  text not null,
  requested_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Échéance pour laquelle le retard a déjà été signalé (évite les doublons).
  overdue_notified_for date,
  unique (school_id, id),
  foreign key (school_id, project_id) references projects (school_id, id) on delete cascade,
  foreign key (school_id, requested_by) references memberships (school_id, id),
  foreign key (school_id, handled_by) references memberships (school_id, id),
  foreign key (school_id, published_by) references memberships (school_id, id),
  check (status <> 'publie' or (cardinality(published_channels) > 0 and published_by is not null and published_at is not null))
);
create index communication_requests_school on communication_requests (school_id, status, due_date);
create index communication_requests_project on communication_requests (project_id);

create table communication_request_media (
  school_id  uuid not null references schools(id) on delete cascade,
  request_id uuid not null,
  media_id   uuid not null,
  primary key (request_id, media_id),
  foreign key (school_id, request_id) references communication_requests (school_id, id) on delete cascade,
  foreign key (school_id, media_id) references media (school_id, id) on delete cascade
);
create index communication_request_media_media on communication_request_media (media_id);

-- ── Duplication : origine d'une tâche reprise d'un autre projet ──────────────

alter table tasks drop constraint tasks_origin_check;
alter table tasks add constraint tasks_origin_check
  check (origin in ('manuelle', 'ia', 'regles', 'modele', 'copie'));

alter table projects
  add constraint projects_duplicated_from_fk
      foreign key (school_id, duplicated_from) references projects (school_id, id)
      on delete set null (duplicated_from);
create index projects_archives on projects (school_id, archived_at) where archived_at is not null;

-- ── Recherche : texte sans accents ni majuscules ─────────────────────────────

create or replace function app.fold(t text) returns text
  language sql immutable parallel safe
  as $$
    select replace(replace(replace(replace(
      translate(lower(coalesce(t, '')),
                'àáâãäåçèéêëìíîïñòóôõöùúûüýÿÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝ',
                'aaaaaaceeeeiiiinooooouuuuyyaaaaaaceeeeiiiinooooouuuuy'),
      'œ', 'oe'), 'Œ', 'oe'), 'æ', 'ae'), 'Æ', 'ae')
  $$;
grant execute on function app.fold(text) to ps_app;

-- ── Droits et isolation ──────────────────────────────────────────────────────

grant select, insert, update, delete on
  project_reviews, media, communication_requests, communication_request_media to ps_app;

do $$
declare
  t text;
begin
  foreach t in array array[
    'project_reviews', 'media', 'communication_requests', 'communication_request_media'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy isolation_etablissement on %I for all to ps_app
         using (school_id = app.school_id())
         with check (school_id = app.school_id())', t);
  end loop;
end $$;
