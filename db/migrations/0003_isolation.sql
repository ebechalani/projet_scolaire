-- ─────────────────────────────────────────────────────────────────────────────
-- 0003 — Droits du rôle applicatif et politiques d'isolation (RLS)
-- ─────────────────────────────────────────────────────────────────────────────

grant usage on schema public to ps_app;
grant select, insert, update, delete on all tables in schema public to ps_app;
do $$
begin
  if to_regclass('public.schema_migrations') is not null then
    revoke all on table public.schema_migrations from ps_app;
  end if;
end $$;

-- Tables en ajout seul : l'application ne peut ni les modifier ni les purger.
revoke update, delete on project_versions, project_events, document_versions,
                         audit_log, school_request_events from ps_app;

-- ── Tables métier : visibles uniquement dans l'établissement actif ───────────
do $$
declare
  t text;
begin
  foreach t in array array[
    'school_years', 'cycles', 'levels', 'classes', 'ref_items', 'currencies',
    'workflow_rules', 'workflow_rule_steps',
    'projects', 'project_classes', 'project_people', 'budget_lines',
    'project_versions', 'approval_steps', 'project_events',
    'notifications', 'documents', 'document_versions'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy isolation_etablissement on %I for all to ps_app
         using (school_id = app.school_id())
         with check (school_id = app.school_id())', t);
  end loop;
end $$;

-- ── Tables de la plateforme ──────────────────────────────────────────────────

alter table users enable row level security;
create policy users_lecture on users for select to ps_app using (
  app.is_system()
  or id = app.user_id()
  or app.is_platform_admin()
  or exists (select 1 from memberships m where m.user_id = users.id and m.school_id = app.school_id())
);
create policy users_ecriture on users for insert to ps_app with check (app.is_system());
create policy users_maj on users for update to ps_app using (app.is_system()) with check (app.is_system());

alter table sessions enable row level security;
create policy sessions_systeme on sessions for all to ps_app
  using (app.is_system()) with check (app.is_system());

alter table memberships enable row level security;
create policy memberships_lecture on memberships for select to ps_app using (
  app.is_system() or user_id = app.user_id() or school_id = app.school_id()
);
create policy memberships_insertion on memberships for insert to ps_app with check (
  school_id = app.school_id() or app.is_platform_admin()
);
create policy memberships_maj on memberships for update to ps_app
  using (school_id = app.school_id() or app.is_system())
  with check (school_id = app.school_id() or app.is_system());
create policy memberships_suppression on memberships for delete to ps_app
  using (school_id = app.school_id());

alter table schools enable row level security;
create policy schools_lecture on schools for select to ps_app using (
  app.is_system()
  or app.is_platform_admin()
  or id = app.school_id()
  or exists (select 1 from memberships m where m.school_id = schools.id and m.user_id = app.user_id())
);
create policy schools_insertion on schools for insert to ps_app with check (app.is_platform_admin());
create policy schools_maj on schools for update to ps_app
  using (app.is_platform_admin() or id = app.school_id())
  with check (app.is_platform_admin() or id = app.school_id());

alter table school_requests enable row level security;
create policy school_requests_lecture on school_requests for select to ps_app using (
  requester_user_id = app.user_id() or app.is_platform_admin()
);
create policy school_requests_insertion on school_requests for insert to ps_app with check (
  requester_user_id = app.user_id()
);
create policy school_requests_maj on school_requests for update to ps_app
  using (requester_user_id = app.user_id() or app.is_platform_admin())
  with check (requester_user_id = app.user_id() or app.is_platform_admin());

alter table school_request_events enable row level security;
create policy school_request_events_lecture on school_request_events for select to ps_app using (
  exists (select 1 from school_requests r where r.id = request_id)
);
create policy school_request_events_insertion on school_request_events for insert to ps_app with check (
  actor_user_id = app.user_id() and exists (select 1 from school_requests r where r.id = request_id)
);

alter table audit_log enable row level security;
create policy audit_log_lecture on audit_log for select to ps_app using (
  (school_id is not null and school_id = app.school_id())
  or (school_id is null and app.is_platform_admin())
);
create policy audit_log_insertion on audit_log for insert to ps_app with check (true);
