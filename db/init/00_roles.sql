-- Préparation d'un serveur PostgreSQL LOCAL de développement (mots de passe de
-- développement, à ne jamais réutiliser sur une base hébergée).
--   ps_owner   : propriétaire, exécute les migrations (crée le rôle ps_app)
--   ps_runtime : compte de l'application ; il n'agit qu'en endossant « ps_app »,
--                rôle restreint soumis aux politiques d'isolation (RLS).
create role ps_owner login password 'ps_owner_dev' createrole;
create role ps_runtime login password 'ps_runtime_dev' noinherit;
create database projets_scolaires owner ps_owner;
create database projets_scolaires_test owner ps_owner;
create database projets_scolaires_e2e owner ps_owner;
