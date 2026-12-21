-- ─────────────────────────────────────────────────────────────────────────────
-- 0011 — Troisième logo de l'en-tête des documents
-- ─────────────────────────────────────────────────────────────────────────────
-- Facultatif, comme le second. Lorsque les trois logos sont présents, il se
-- place au centre de l'en-tête des fiches et des documents imprimés ou exportés.

alter table schools
  add column third_logo_data bytea,
  add column third_logo_mime text;
