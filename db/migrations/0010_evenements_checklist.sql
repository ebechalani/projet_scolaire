-- ─────────────────────────────────────────────────────────────────────────────
-- 0010 — Événements paramétrés, compétences à cocher, visa de la vie scolaire
-- ─────────────────────────────────────────────────────────────────────────────
-- Purement additive : aucune donnée existante n'est modifiée.

-- Deux nouvelles listes de référence, tenues par l'administrateur local :
--   « evenement »  : événements de l'établissement (semaine thématique…) auxquels
--                    une fiche action peut être rattachée, toujours sous le même nom ;
--   « competence » : compétences travaillées, à cocher dans la fiche.
alter table ref_items drop constraint ref_items_kind_check;
alter table ref_items add constraint ref_items_kind_check
  check (kind in ('discipline', 'axe', 'objectif_pe', 'parcours', 'salle', 'competence', 'evenement'));

-- Rattachement d'une fiche à un événement du même établissement.
alter table projects add column event_id uuid;
alter table projects add constraint projects_event_fk
  foreign key (school_id, event_id) references ref_items (school_id, id);
create index projects_event_idx on projects (school_id, event_id) where event_id is not null;

-- La vie scolaire peut porter une étape de visa (par exemple la validation des dates).
alter table workflow_rule_steps
  drop constraint workflow_rule_steps_role_check,
  add constraint workflow_rule_steps_role_check
    check (role in ('vie_scolaire', 'direction_cycle', 'finance', 'chef_etablissement', 'proviseur_adjoint'));

alter table approval_steps
  drop constraint approval_steps_role_check,
  add constraint approval_steps_role_check
    check (role in ('vie_scolaire', 'direction_cycle', 'finance', 'chef_etablissement', 'proviseur_adjoint'));
