-- Fiche action alignée sur le modèle papier de l'établissement : la rubrique
-- « Objectifs visés du projet d'établissement » devient une liste paramétrable,
-- au même titre que les axes.

alter table ref_items drop constraint ref_items_kind_check;
alter table ref_items add constraint ref_items_kind_check
  check (kind in ('discipline', 'axe', 'objectif_pe', 'parcours', 'salle'));
