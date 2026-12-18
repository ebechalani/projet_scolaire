# Connexion Microsoft 365 (Microsoft Entra ID)

L'application utilise OpenID Connect (flux « code d'autorisation » avec PKCE) au
moyen de la bibliothèque maintenue `oauth4webapi`. Elle ne demande que les
étendues `openid profile email` à la connexion : elle ne lit ni la messagerie, ni
les fichiers. L'annuaire de l'organisation n'est lu que dans un cas, facultatif :
l'import de membres depuis un groupe, à la demande de l'administrateur local
(section 5).

> Cette intégration a été vérifiée par des tests automatisés contre un émetteur
> OpenID Connect **simulé en local**. Elle n'a **pas** encore été exercée contre
> Microsoft : cela demande l'enregistrement ci-dessous, que vous seul pouvez faire.

## 1. Enregistrer l'application

Dans le [centre d'administration Microsoft Entra](https://entra.microsoft.com),
avec un compte autorisé à enregistrer des applications :

1. **Applications → Inscriptions d'applications → Nouvelle inscription.**
2. **Nom** : par exemple « Projets scolaires ».
3. **Types de comptes pris en charge** : « Comptes dans un annuaire d'organisation
   (tout locataire Microsoft Entra ID – Multilocataire) ». Les comptes Microsoft
   personnels ne sont pas acceptés par l'application.
4. **URI de redirection** (plateforme « Web ») :
   `https://VOTRE-DOMAINE/api/auth/microsoft/callback`
   En local : `http://localhost:3000/api/auth/microsoft/callback`.
5. Après création, copiez l'**ID d'application (client)** → `MICROSOFT_CLIENT_ID`.
6. **Certificats et secrets → Nouveau secret client** : copiez sa **valeur**
   → `MICROSOFT_CLIENT_SECRET`. Notez sa date d'expiration pour le renouveler.
7. **API autorisées** : les autorisations déléguées `openid`, `profile` et `email`
   de Microsoft Graph suffisent.

Les deux valeurs se placent dans `.env.local` (jamais dans le dépôt) ou dans les
variables d'environnement de l'hébergeur. `APP_URL` doit correspondre exactement
à l'adresse publique : elle sert à construire l'URI de redirection.

`MICROSOFT_AUTHORITY` vaut par défaut
`https://login.microsoftonline.com/organizations/v2.0` (toute organisation). Pour
restreindre à une seule organisation, remplacez `organizations` par son
identifiant de locataire.

## 2. Consentement dans chaque organisation

À la première connexion d'un membre d'une organisation, Microsoft demande le
consentement pour les étendues ci-dessus. Selon la politique de l'organisation,
un administrateur Microsoft 365 de l'école peut devoir l'accorder une fois pour
tous (« consentement de l'administrateur »).

## 3. Désigner le premier super-administrateur

Le super-administrateur n'est jamais « le premier inscrit » : il est désigné par
la variable `PLATFORM_ADMINS`, sous la forme `identifiantOrganisation:identifiantPersonne`
(plusieurs valeurs séparées par des virgules).

1. Connectez-vous une première fois avec le compte Microsoft concerné.
2. Ouvrez **Mon accès** : la rubrique « Mon identité Microsoft » affiche
   l'identifiant stable `organisation:personne`.
3. Copiez cette valeur dans `PLATFORM_ADMINS`, puis redémarrez l'application.

Ce droit est réévalué à chaque requête : retirer la valeur le supprime aussitôt.

## 4. Ce que l'application vérifie à chaque connexion

- signature du jeton d'identité, émetteur de l'organisation, audience, nonce et
  expiration ; paramètre `state` et vérificateur PKCE ;
- présence des identifiants stables `tid` (organisation) et `oid` (personne),
  qui identifient le compte même si son adresse change ;
- refus des comptes personnels.

Être membre de la même organisation Microsoft, ou partager le même domaine de
messagerie, ne donne **aucun** accès à un établissement : il faut y avoir été
autorisé nominativement par l'administrateur local (adresse exacte), ou être le
demandeur d'une inscription approuvée.


## 5. Facultatif : importer les membres d'un groupe Microsoft 365

Dans *Paramètres → Membres → Importer plusieurs personnes*, l'administrateur
local peut choisir un groupe Microsoft 365 (équipe, service) et autoriser d'un
coup les personnes qu'il coche. Sans cette section, l'import par **liste collée**
fonctionne déjà, sans aucune autorisation supplémentaire.

> Cette fonction a été vérifiée contre un annuaire **simulé en local**. Elle
> n'a **pas** été exercée contre Microsoft Graph : le premier essai réel se fera
> chez vous, après les réglages ci-dessous.

### Ce que l'administrateur Microsoft 365 de l'établissement doit faire

Dans l'inscription de l'application (section 1) :

1. **API autorisées → Ajouter une autorisation → Microsoft Graph →
   Autorisations déléguées**, puis cocher :
   - `GroupMember.Read.All` — lire les groupes et leurs membres ;
   - `User.ReadBasic.All` — lire le nom et l'identifiant de connexion des membres.
2. **Accorder le consentement de l'administrateur** pour l'organisation.
   `GroupMember.Read.All` l'exige toujours : sans lui, Microsoft refuse et
   l'application affiche un message qui le dit.

Aucune URI de redirection supplémentaire n'est nécessaire, et aucune
autorisation « d'application » : la lecture se fait au nom de la personne
connectée, avec ses propres droits dans l'annuaire.

Si l'application est inscrite dans une autre organisation que celle de
l'établissement (inscription multilocataire), le consentement se donne dans
l'organisation de l'établissement, par son propre administrateur Microsoft 365.

### Ce que l'application fait, et ne fait pas

- Les autorisations d'annuaire ne sont demandées **que** pendant l'import, jamais
  à la connexion ordinaire des autres utilisateurs.
- Lecture seule : l'application ne modifie ni groupe ni compte.
- Elle lit les groupes de la personne connectée (ou ceux qu'elle cherche par
  nom), puis les membres **directs** du groupe choisi : nom affiché et
  identifiant de connexion. Rien d'autre (ni photo, ni téléphone, ni messagerie).
- Les comptes invités d'une autre organisation et les sous-groupes sont écartés.
- Un groupe de plus de 300 membres est refusé. **N'importez jamais un groupe
  d'élèves ou de familles** : l'application n'en a pas besoin.
- Le jeton Microsoft n'est ni enregistré ni journalisé ; il sert le temps d'une
  lecture. La liste lue est une proposition temporaire, propre à
  l'établissement, supprimée à l'import, à l'abandon, et au plus tard une heure
  après.
- Le compte qui donne son accord à Microsoft doit être celui de l'administrateur
  local connecté, dans l'organisation de son établissement ; sinon la lecture
  est refusée.
- L'accès reste nominatif : appartenir au groupe ne donne aucun droit. Seules
  les personnes cochées sont autorisées, chacune par sa propre ligne, consignée
  au journal ; l'accès ne devient effectif qu'à leur première connexion.
