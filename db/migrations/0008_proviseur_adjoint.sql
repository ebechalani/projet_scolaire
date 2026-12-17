-- ─────────────────────────────────────────────────────────────────────────────
-- 0008 — Rôle « Proviseur adjoint »
-- ─────────────────────────────────────────────────────────────────────────────
-- Nouveau rôle attribuable aux membres. Il peut porter une étape de visa dans
-- un circuit de validation, comme la direction du cycle, le service financier
-- et le chef d'établissement. Les valeurs existantes restent toutes valides.

alter table memberships
  drop constraint memberships_roles_check,
  add constraint memberships_roles_check
    check (roles <@ array['admin', 'enseignant', 'direction_cycle', 'finance', 'chef_etablissement',
                          'proviseur_adjoint', 'vie_scolaire', 'communication']::text[]);

alter table workflow_rule_steps
  drop constraint workflow_rule_steps_role_check,
  add constraint workflow_rule_steps_role_check
    check (role in ('direction_cycle', 'finance', 'chef_etablissement', 'proviseur_adjoint'));

alter table approval_steps
  drop constraint approval_steps_role_check,
  add constraint approval_steps_role_check
    check (role in ('direction_cycle', 'finance', 'chef_etablissement', 'proviseur_adjoint'));

alter table tasks
  drop constraint tasks_suggested_role_check,
  add constraint tasks_suggested_role_check
    check (suggested_role in ('admin', 'enseignant', 'direction_cycle', 'finance', 'chef_etablissement',
                              'proviseur_adjoint', 'vie_scolaire', 'communication'));

alter table task_templates
  drop constraint task_templates_suggested_role_check,
  add constraint task_templates_suggested_role_check
    check (suggested_role in ('admin', 'enseignant', 'direction_cycle', 'finance', 'chef_etablissement',
                              'proviseur_adjoint', 'vie_scolaire', 'communication'));
