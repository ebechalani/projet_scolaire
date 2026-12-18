# Mise en ligne avec Vercel et Neon

Ce guide décrit, étape par étape, la mise en ligne de l'application sur
[Vercel](https://vercel.com) (l'application) et [Neon](https://neon.tech) (la
base PostgreSQL).

> **Ce qui a été vérifié.** Le dépôt a été préparé et essayé **en local** : la
> compilation dans les conditions de Vercel, la mise à jour automatique de la
> base, ses garde-fous, le chiffrement de la connexion et la tâche planifiée.
> **Aucun déploiement réel n'a été fait** : ni Vercel ni Neon n'ont été utilisés,
> aucun compte n'a été créé. Les libellés des écrans de ces services peuvent
> différer légèrement de ceux indiqués ici.

Comptez environ une heure. Vous aurez besoin d'un compte GitHub (celui du
dépôt), d'un compte Microsoft 365 autorisé à enregistrer une application, et
d'un endroit sûr pour noter trois secrets (un gestionnaire de mots de passe).

**Règle à garder en tête : un secret ne se colle que dans les réglages de Neon,
de Vercel ou de Microsoft.** Jamais dans une conversation, un e-mail, un fichier
du dépôt ou une capture d'écran.

## Sommaire

1. [Coûts à connaître](#1-coûts-à-connaître)
2. [Préparer GitHub](#2-préparer-github)
3. [Créer la base sur Neon](#3-créer-la-base-sur-neon)
4. [Créer le compte de l'application dans la base](#4-créer-le-compte-de-lapplication-dans-la-base)
5. [Noter les deux adresses de connexion](#5-noter-les-deux-adresses-de-connexion)
6. [Créer le projet sur Vercel](#6-créer-le-projet-sur-vercel)
7. [Brancher Microsoft 365](#7-brancher-microsoft-365)
8. [Désigner le super-administrateur](#8-désigner-le-super-administrateur)
9. [Vérifier la mise en ligne](#9-vérifier-la-mise-en-ligne)
10. [Vie courante : mises à jour, sauvegardes, limites](#10-vie-courante--mises-à-jour-sauvegardes-limites)
11. [En cas d'échec du déploiement](#11-en-cas-déchec-du-déploiement)

## 1. Coûts à connaître

Rien n'est souscrit par ce dépôt. Les montants et limites changent : vérifiez-les
sur les pages de tarifs au moment de l'inscription.

| Service | Pour démarrer | À surveiller |
|---|---|---|
| Vercel | Offre gratuite (« Hobby ») | Elle est réservée à un usage personnel et non commercial. L'usage réel par un établissement peut relever de l'offre payante : lisez les conditions de Vercel avant d'ouvrir l'application aux équipes. |
| Neon | Offre gratuite | Espace de stockage limité et historique de restauration court. Les pièces jointes et les médias sont enregistrés dans la base : l'espace se remplit avec l'usage. Une offre payante sera probablement nécessaire en usage réel. |
| Microsoft Entra ID | Inclus avec Microsoft 365 | — |
| E-mails, agent IA, nom de domaine | Facultatifs, non configurés ici | Payants selon le fournisseur |

## 2. Préparer GitHub

Dans le dépôt, **Settings → General → Default branch** : choisissez `main`.
Vercel publiera ce qui se trouve sur cette branche.

## 3. Créer la base sur Neon

1. Créez un compte sur Neon, puis un projet. Si votre compte Neon est géré par
   Vercel, voyez l'encadré ci-dessous.
2. **Version de PostgreSQL : 16** si le choix est proposé. C'est la version avec
   laquelle l'application a été testée ; elle n'a pas été essayée avec une
   version plus récente.
3. **Région : Europe (Francfort)**, sur AWS. L'application est configurée pour
   s'exécuter dans la même région (`fra1` dans `vercel.json`) ; les garder
   proches évite des lenteurs.
4. Laissez le nom de base proposé (`neondb`).

Neon crée un compte propriétaire (en général `neondb_owner`). Il servira
uniquement aux mises à jour de la base, jamais à l'application.

> **Si votre compte Neon est géré par Vercel** (l'en-tête de la console affiche
> « Neon × Vercel » et le bouton « New project » est grisé), la base se crée
> depuis Vercel :
>
> 1. Dans Vercel, onglet **Storage → Create Database → Neon**.
> 2. Choisissez la région de **Francfort** et l'offre gratuite, puis créez la
>    base. Elle apparaît ensuite dans la console Neon (« Open in Neon »).
> 3. **Ne la reliez pas au projet Vercel de l'application** (« Connect
>    Project »). Cette liaison ajouterait d'elle-même une variable
>    `DATABASE_URL` désignant le compte propriétaire, pour tous les
>    environnements ; le déploiement la refuserait. Les deux adresses se
>    saisissent à la main à l'étape 6.
> 4. Si la liaison a déjà été faite : retirez-la, ou refaites-la avec un préfixe
>    personnalisé (par exemple `NEON`) et pour « Production » seulement, afin
>    que ses variables ne portent pas les noms attendus par l'application.
>
> N'utilisez pas un projet Neon qui sert déjà à une autre application.

## 4. Créer le compte de l'application dans la base

L'application se connecte avec un compte **sans aucun privilège**, `ps_runtime`.
Il ne peut agir qu'à travers le rôle restreint `ps_app`, soumis aux règles
d'isolation entre établissements.

Ouvrez le **SQL Editor** de Neon.

1. Générez un mot de passe (64 caractères, sans signe particulier) :

   ```sql
   select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
   ```

   Copiez le résultat dans votre gestionnaire de mots de passe.

2. Créez le compte, en remplaçant `MOT_DE_PASSE` par ce résultat :

   ```sql
   create role ps_runtime login noinherit password 'MOT_DE_PASSE';
   ```

> **Créez ce compte par cette commande, pas par la page « Roles » de Neon.**
> D'après la documentation de Neon, un rôle créé depuis leur console reçoit des
> privilèges étendus. Le déploiement contrôle ce point et **refuse de continuer**
> si le compte de l'application est trop puissant.

N'exécutez rien d'autre : les tables et le rôle `ps_app` seront créés
automatiquement au premier déploiement.

## 5. Noter les deux adresses de connexion

Dans Neon, le bouton **Connect** affiche une adresse de cette forme :

```
postgresql://COMPTE:MOT_DE_PASSE@SERVEUR/neondb?sslmode=require
```

Il vous en faut deux.

| Variable | Compte | Serveur | Comment l'obtenir |
|---|---|---|---|
| `DATABASE_MIGRATION_URL` | propriétaire (`neondb_owner`) | **direct** : « Connection pooling » désactivé, pas de `-pooler` dans le nom | Copiez l'adresse telle quelle. |
| `DATABASE_URL` | `ps_runtime` | **regroupé** : « Connection pooling » activé, le nom contient `-pooler` | Copiez l'adresse, puis remplacez à la main le compte par `ps_runtime` et le mot de passe par celui de l'étape 4. |

Le déploiement vérifie que les deux adresses désignent deux comptes différents
et que l'adresse de mise à jour est bien l'adresse directe.

## 6. Créer le projet sur Vercel

1. Créez un compte Vercel avec votre compte GitHub, puis **Add New → Project**
   et importez le dépôt.
2. Ne modifiez ni la commande de construction ni la région : `vercel.json` les
   fixe (mise à jour de la base puis compilation, région de Francfort, tâche
   planifiée quotidienne).
3. Avant de lancer le déploiement, ouvrez **Environment Variables** et ajoutez
   les variables ci-dessous **pour l'environnement « Production » uniquement**.

| Variable | Valeur |
|---|---|
| `DATABASE_URL` | adresse regroupée du compte `ps_runtime` (étape 5) |
| `DATABASE_MIGRATION_URL` | adresse directe du compte propriétaire (étape 5) |
| `DATABASE_SSL` | `require` |
| `APP_URL` | provisoirement `https://exemple.invalid` — corrigée à l'étape 7 |
| `CRON_SECRET` | un second résultat de la commande de génération de l'étape 4 (relancez-la) |
| `AI_PROVIDER` | `aucun` (pour brancher Gemini ou Claude plus tard : [`agent-ia.md`](agent-ia.md)) |
| `EMAIL_PROVIDER` | `aucun` |

Ne définissez **jamais** `AUTH_DEV_LOGIN` : les identités fictives n'existent
qu'en test local, et l'application les refuse de toute façon en production.

4. Lancez le déploiement. Dans le journal de construction, vous devez lire
   une ligne « ✓ migration appliquée » par fichier de `db/migrations`, puis « ✓ le compte « ps_runtime »
   peut endosser le rôle ps_app » et « Base à jour. ».
5. Notez l'adresse attribuée par Vercel (par exemple
   `https://nom-du-projet.vercel.app`) : c'est l'adresse publique.
6. Dans **Settings → Environments** (ou **Git**), vérifiez que la branche de
   production est bien `main`.

À ce stade la page d'accueil s'affiche, mais la connexion n'est pas encore
possible : il manque Microsoft 365.

## 7. Brancher Microsoft 365

1. Suivez [`microsoft-entra.md`](microsoft-entra.md) pour enregistrer
   l'application. L'URI de redirection est l'adresse publique suivie de
   `/api/auth/microsoft/callback`.
2. Dans Vercel, **Settings → Environment Variables** (Production) :
   - corrigez `APP_URL` avec l'adresse publique exacte, sans barre finale ;
   - ajoutez `MICROSOFT_CLIENT_ID` et `MICROSOFT_CLIENT_SECRET`.
3. **Redéployez** (onglet *Deployments*, menu du dernier déploiement,
   *Redeploy*). Une variable modifiée ne s'applique qu'au déploiement suivant.

## 8. Désigner le super-administrateur

Le super-administrateur est désigné par configuration, jamais par le premier
inscrit.

1. Connectez-vous à l'application avec le compte Microsoft concerné.
2. Ouvrez **Mon accès** et copiez l'identifiant de la rubrique « Mon identité
   Microsoft » (forme `organisation:personne`).
3. Dans Vercel, ajoutez la variable `PLATFORM_ADMINS` avec cette valeur
   (Production), puis redéployez.

Il gère les établissements sans accès au contenu de leurs dossiers.

## 9. Vérifier la mise en ligne

- [ ] La page d'accueil propose uniquement la connexion Microsoft, sans liste
      d'identités fictives ni avertissement de configuration.
- [ ] La connexion Microsoft aboutit et revient sur l'application.
- [ ] Le super-administrateur voit l'espace **Plateforme**.
- [ ] Une demande d'inscription d'établissement peut être déposée puis acceptée.
- [ ] Dans l'établissement : créer une fiche, joindre une pièce, exporter la
      fiche en PDF et en Word.
- [ ] Avec un compte d'un autre établissement, l'adresse directe de cette fiche
      répond « introuvable ».
- [ ] Dans Vercel, **Settings → Cron Jobs** montre `/api/cron`, une fois par
      jour ; après le premier passage, son journal indique une réponse 200.

La tâche planifiée contrôle les retards et envoie les e-mails en attente. Elle
passe chaque jour vers 4 h UTC (l'horaire exact dépend de l'offre Vercel). Sans
`CRON_SECRET`, elle reste fermée et ces contrôles se font au fil de l'usage.

## 10. Vie courante : mises à jour, sauvegardes, limites

**Mises à jour.** Chaque fusion dans `main` déclenche un déploiement. Les
nouvelles migrations de `db/migrations` sont appliquées avant la compilation ;
si l'une échoue, le déploiement s'arrête et la version en ligne reste en place.

**Aperçus.** Vercel construit aussi un aperçu pour chaque branche ou demande de
fusion. Un aperçu **ne touche jamais la base** : les migrations sont ignorées,
et, les variables étant réservées à la production, il ne peut pas s'y connecter.
Ne cochez pas « Preview » pour les variables de la base.

**Sauvegardes.** Neon conserve un historique permettant de revenir à un instant
passé ; sa durée dépend de l'offre. Avant d'y placer des données réelles,
vérifiez cette durée et faites un essai de restauration. Un export régulier
(`pg_dump`) vers un lieu sûr reste recommandé.

**Limites connues.**

- Pièces et médias : 4 Mo par fichier, ce qui reste sous la limite d'envoi de
  Vercel. Ce point n'a pas été vérifié sur Vercel.
- La base se met en veille après quelques minutes sans activité (offre
  gratuite) : la première page suivante peut mettre une à deux secondes de plus.
- Les fichiers sont enregistrés dans la base. Le passage à un stockage de
  fichiers dédié figure dans la feuille de route.

**Rotation des secrets.** Pour changer le mot de passe de `ps_runtime` :
`alter role ps_runtime password '…';` dans le SQL Editor, mise à jour de
`DATABASE_URL` dans Vercel, puis redéploiement. Le secret Microsoft a une date
d'expiration : notez-la.

## 11. En cas d'échec du déploiement

Le journal de construction de Vercel affiche l'un de ces messages. Aucun ne
contient de mot de passe.

| Message | Cause | Remède |
|---|---|---|
| « Variable(s) absente(s) pour la mise en production » | `DATABASE_URL` ou `DATABASE_MIGRATION_URL` manque pour « Production » | Ajoutez-la, redéployez |
| « doit être l'adresse DIRECTE de la base » | L'adresse avec `-pooler` a été mise dans `DATABASE_MIGRATION_URL` | Inversez ou corrigez les deux adresses |
| « le compte … n'existe pas encore dans la base » | L'étape 4 n'a pas été faite, ou le nom diffère | Créez `ps_runtime` |
| « l'application se connecterait avec le compte propriétaire » | Les deux adresses désignent le même compte, ou la base a été reliée au projet depuis Vercel (étape 3) | `DATABASE_URL` doit utiliser `ps_runtime` |
| « est super-utilisateur », « BYPASSRLS », « CREATEROLE », « appartient aussi à » | Le compte a été créé depuis la console Neon | Supprimez-le (`drop role ps_runtime;`) et recréez-le par la commande de l'étape 4 |
| « password authentication failed » | Mot de passe mal recopié dans une adresse | Corrigez la variable |
| « Échec de la migration … » | Une migration n'a pas pu s'appliquer | Rien n'a été modifié par cette migration ; transmettez le message (sans les adresses de connexion) |

Une fois en ligne, si une page affiche une erreur, consultez **Logs** dans
Vercel : les messages de l'application n'y inscrivent aucun secret.
