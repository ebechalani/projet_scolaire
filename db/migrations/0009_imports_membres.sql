-- ─────────────────────────────────────────────────────────────────────────────
-- 0009 — Import groupé de membres (liste collée ou groupe Microsoft 365)
-- ─────────────────────────────────────────────────────────────────────────────
-- Une proposition d'import est TEMPORAIRE : elle contient les personnes (nom et
-- adresse professionnelle) lues dans la liste ou le groupe, le temps que
-- l'administrateur local choisisse qui autoriser. Rien n'accorde d'accès tant
-- qu'il n'a pas confirmé, personne par personne. Aucun jeton Microsoft n'est
-- enregistré. Les propositions expirées sont supprimées.

create table member_imports (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  created_by  uuid not null,
  source      text not null check (source in ('liste', 'microsoft')),
  label       text not null,
  -- Groupes proposés au choix : [{ "id": …, "name": …, "mail": … }]
  groups      jsonb not null default '[]',
  -- Personnes proposées : [{ "email": …, "displayName": … }]
  entries     jsonb not null default '[]',
  -- Lignes ou comptes écartés à la lecture (illisibles, invités, doublons).
  skipped     integer not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

create index member_imports_school_idx on member_imports (school_id, expires_at);

grant select, insert, update, delete on member_imports to ps_app;
alter table member_imports enable row level security;
create policy isolation_etablissement on member_imports for all to ps_app
  using (school_id = app.school_id())
  with check (school_id = app.school_id());
