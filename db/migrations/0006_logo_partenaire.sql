-- Second logo de l'en-tête des documents (réseau, partenaire, homologation),
-- placé à droite comme sur le formulaire papier de l'établissement.

alter table schools
  add column partner_logo_data bytea,
  add column partner_logo_mime text;
