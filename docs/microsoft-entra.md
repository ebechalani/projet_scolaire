# Connexion Microsoft 365 (Microsoft Entra ID)

L'application utilise OpenID Connect (flux « code d'autorisation » avec PKCE) au
moyen de la bibliothèque maintenue `oauth4webapi`. Elle ne demande que les
étendues `openid profile email` : elle ne lit ni la messagerie, ni les fichiers,
ni l'annuaire de l'organisation.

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
