# Projets scolaires

Application web multi-établissements de gestion des projets scolaires. Une **fiche
action** saisie une seule fois alimente le calendrier, les validations, le budget
et les courriers. Chaque établissement dispose d'un espace strictement séparé.

Ce dépôt contient le **premier lot** : inscription et approbation des écoles,
connexion Microsoft 365, rôles et isolation, calendrier, fiche action, budget
simple, circuits de validation configurables, notifications internes et commande
« Préparer une circulaire ». La suite figure dans la [feuille de route](#feuille-de-route).

## Sommaire

- [Démarrage rapide](#démarrage-rapide)
- [Reproduire la démonstration](#reproduire-la-démonstration)
- [Tests et vérifications](#tests-et-vérifications)
- [État du premier lot](#état-du-premier-lot)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Réglages retenus par défaut](#réglages-retenus-par-défaut-tous-réversibles)
- [Mise en ligne et services payants](#mise-en-ligne-et-services-payants)
- [Feuille de route](#feuille-de-route)

## Démarrage rapide

Prérequis : Node.js 20.9 ou plus récent, et PostgreSQL 16 (installé sur le poste,
ou lancé avec Docker).

```bash
npm install
```

```bash
cp .env.example .env.local
```

Dans `.env.local`, pour l'environnement de test local, renseignez ces deux lignes
(identités **fictives**, voir plus bas) :

```
AUTH_DEV_LOGIN=true
PLATFORM_ADMINS=00000000-0000-4000-8000-00000000aaaa:00000000-0000-4000-8000-000000000001
```

Préparez PostgreSQL, **au choix** :

```bash
docker compose up -d
```

ou, avec un PostgreSQL déjà installé (compte administrateur `postgres`) :

```bash
psql -U postgres -f db/init/00_roles.sql
```

Puis créez les tables et installez le jeu de données fictives :

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run dev
```

L'application répond sur <http://localhost:3000>.

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` puis `npm run start` | Compilation et serveur de production |
| `npm run db:migrate` | Applique les migrations SQL de `db/migrations` |
| `npm run db:seed` | Installe le jeu de démonstration (refusé en production) |
| `npm run db:reset` | Vide une base **locale** puis rejoue les migrations |
| `npm test` | Tests unitaires et d'intégration (base `projets_scolaires_test`) |
| `npm run test:e2e` | Scénarios dans le navigateur (base `projets_scolaires_e2e`) |
| `npm run lint`, `npm run typecheck` | Analyse statique |

## Reproduire la démonstration

Le jeu de démonstration crée deux écoles fictives et une demande d'inscription en
attente. En mode de test local, la page d'accueil propose les identités fictives ;
un bandeau jaune rappelle en permanence qu'il ne s'agit pas de données réelles.

| École | Personne fictive | Rôle |
|---|---|---|
| Plateforme | Camille Durand | Super-administratrice |
| A — Lycée des Cèdres | Nadine Khoury | Administratrice locale |
| A | Karim Haddad, Léa Martin | Enseignants |
| A | Rima Saad | Direction du cycle (collège et lycée) |
| A | Maya Aoun | Direction du cycle (primaire) |
| A | Georges Nassar | Service financier |
| A | Hala Farah | Cheffe d'établissement |
| A | Sami Rahme | Vie scolaire |
| A | Paul Visiteur | Même organisation Microsoft, **aucune autorisation** |
| B — Collège Les Oliviers | Omar Fayad, Sarah Mansour, Yara Karam | Administrateur et chef d'établissement, enseignante, direction |
| Nouvel établissement | Tarek Salameh | Demandeur (École du Littoral, en attente) |

Parcours conseillé (ouvrez une fenêtre de navigation privée par personne) :

1. **Tarek Salameh** : `/accueil` le renvoie vers « Mon accès » ; sa demande est
   « en attente ». **Camille Durand** : *Plateforme → Examiner → Approuver*.
   Tarek entre alors dans son espace et peut configurer ses circuits.
2. **Nadine Khoury** : *Paramètres → Circuits de validation*. Deux règles de test
   existent : « Intervention gratuite — circuit court » (un visa) et « Sortie à
   partir de 300 USD — trois visas ». L'« Aperçu pour une fiche test » montre le
   circuit obtenu à 299,99 USD puis à 300 USD. *Le seuil de 300 USD est une donnée
   de test, pas une règle officielle.*
3. **Karim Haddad** : *Nouvelle fiche action* → « Visite du musée des sciences »,
   sortie, 4e B, 24 élèves, 9 février 2027 de 8 h à 13 h, départ en bus ; budget
   chiffré : 120 USD (établissement, montant global) et 10 USD par élève
   (familles). Le budget affiche 240 USD pour les familles et 360 USD au total.
4. Le récapitulatif signale un chevauchement (la 4e B a déjà une sortie de 10 h à
   11 h). Décalez au 10 février : l'alerte disparaît. Déposez la fiche.
5. **Rima Saad** ouvre le dossier (statut « En cours d'examen »), demande un
   complément motivé. **Karim** corrige et redépose. **Rima**, **Georges Nassar**
   puis **Hala Farah** valident. Karim ne voit jamais de bouton de décision.
6. **Karim** : onglet *Documents → Préparer une circulaire*. Sans clé d'IA, le
   texte porte la mention « Généré sans IA » ; il annonce 10 USD par élève et ne
   reprend ni notes internes ni part de l'établissement.
7. **Sarah Mansour** (école B) : le lien direct du dossier répond « page
   introuvable » ; la fiche n'apparaît ni dans ses listes ni dans son calendrier.
   **Paul Visiteur** ne voit aucun dossier.

Ces étapes sont rejouées automatiquement par `npm run test:e2e`.

## Tests et vérifications

```bash
npm test
```

```bash
npm run test:e2e
```

La première exécution des scénarios de navigateur demande le navigateur de test :

```bash
npx playwright install chromium
```

Les tests n'effectuent **aucun envoi externe** : l'IA est forcée sur le gabarit
local, Microsoft est remplacé par un émetteur OpenID Connect simulé en local, et
les bases utilisées (`…_test`, `…_e2e`) sont distinctes de la base de travail.

| Ce qui est vérifié | Où |
|---|---|
| Budget (centimes, devise par devise, part par élève), choix du circuit, bornes juste sous le seuil et au seuil, ambiguïtés, complétude, dates | `tests/unit` |
| Scénarios 1 à 6 du cahier des charges à travers les services et la base réelle (isolation RLS comprise) | `tests/integration/scenarios.test.ts` |
| Connexion OpenID Connect : PKCE, `state`, nonce, signature, émetteur multi-organisation, refus des comptes personnels | `tests/integration/microsoft-oidc.test.ts` |
| Scénarios 1 à 6 dans le navigateur : inscription, circuits, fiche, chevauchement, trois visas, circulaire, liens directs entre écoles | `tests/e2e/parcours.spec.ts` |

Le scénario 7 du cahier des charges concerne les lots suivants. Sa première
partie est déjà en place : un document dont la fiche a changé (date, lieu, public,
transport, contribution) est marqué « À revérifier ».

## État du premier lot

**Fonctionne et vérifié par des tests automatisés**

- Inscription d'un établissement, complément, refus motivé, approbation ; aucun
  accès aux projets avant approbation.
- Espaces strictement séparés : politiques d'isolation PostgreSQL (RLS) sur toutes
  les tables métier, contrôle des droits à chaque lecture et écriture, réponse
  « introuvable » pour un dossier d'une autre école ou non autorisé.
- Rôles locaux, autorisation nominative des membres, journal des changements de
  droits et des décisions.
- Calendrier (mois, semaine, liste ; liste par défaut sur mobile), compteurs,
  filtres, création depuis une date, distinction brouillon / prévisionnel /
  confirmé par symbole et bordure (pas par la seule couleur).
- Fiche action progressive : enregistrement automatique, reprise, champs propres
  au type, récapitulatif avec liens vers les points manquants, copie de secours
  dans le navigateur si l'enregistrement échoue.
- Détection des chevauchements (classe, personne, salle) sans divulguer un projet
  non partagé ; deux créneaux qui se touchent ne sont pas signalés.
- Budget simple et section réservée au service financier.
- Circuits configurables par type, cycle et budget ; aperçu pour une fiche test ;
  détection des règles ambiguës ; circuit par défaut ; examen explicite quand le
  montant est inconnu ou qu'aucune règle ne peut trancher.
- Dépôt, « reçue non ouverte » puis « en cours d'examen », validation, demande de
  compléments, refus motivé, nouvelle soumission, versions figées, historique,
  relance, révision d'une fiche validée, réalisation, annulation.
- Interdiction de valider sa propre demande, y compris avec plusieurs rôles.
- Notifications internes.
- « Préparer une circulaire » : proposition modifiable, intégrée au dossier
  uniquement après accord ; mention « [à compléter] » pour toute information
  absente ; aperçu avant impression avec en-tête de l'établissement.

**Développé, mais vérifié uniquement contre une simulation**

- **Connexion Microsoft 365** : l'intégration réelle est en place (OpenID Connect,
  bibliothèque `oauth4webapi`). Elle est testée contre un émetteur simulé en
  local. Elle n'a **jamais été exercée contre Microsoft** : il faut pour cela
  l'enregistrement décrit dans [`docs/microsoft-entra.md`](docs/microsoft-entra.md).
- **Connecteur API Claude** : écrit avec le SDK officiel et couvert par le
  typage, mais **jamais appelé** (aucune clé n'était disponible, et les tests
  interdisent tout envoi externe). Le repli « Généré sans IA », lui, est vérifié.
- `docker-compose.yml` et `db/init/00_roles.sql` : fournis mais non exécutés dans
  l'environnement de développement (PostgreSQL y était installé directement).
- Hébergement Vercel / Supabase : l'application est conçue pour y être compatible,
  aucun déploiement n'a été fait.

**Simulé, uniquement en test local**

- Les identités fictives de la page d'accueil. Elles n'existent que si
  `AUTH_DEV_LOGIN=true` **et** que l'application ne tourne pas en production
  (`NODE_ENV=production` les désactive quoi qu'il arrive, et un avertissement
  signale la variable oubliée). Aucun contournement de Microsoft n'existe en
  production.

**Ce qui demande votre intervention**

1. Enregistrer l'application dans Microsoft Entra ID et renseigner
   `MICROSOFT_CLIENT_ID` et `MICROSOFT_CLIENT_SECRET` (guide :
   [`docs/microsoft-entra.md`](docs/microsoft-entra.md)).
2. Désigner le premier super-administrateur dans `PLATFORM_ADMINS`.
3. Choisir l'hébergement et la base de données, puis y renseigner les variables.
4. Facultatif : une clé `ANTHROPIC_API_KEY` et `AI_PROVIDER=claude` pour l'agent IA.

Rien n'a été publié et aucun abonnement n'a été créé.

## Configuration

Toutes les variables sont décrites dans [`.env.example`](.env.example) (aucun
secret dans le dépôt ; `.env.local` est ignoré par git).

| Variable | Rôle |
|---|---|
| `APP_URL` | Adresse publique ; sert à l'URI de redirection Microsoft |
| `DATABASE_URL` | Connexion de l'application (compte `ps_runtime`) |
| `DATABASE_MIGRATION_URL` | Connexion propriétaire, pour les migrations uniquement |
| `DATABASE_SSL` | `require` pour une base hébergée |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_AUTHORITY` | Connexion Microsoft 365 |
| `PLATFORM_ADMINS` | Super-administrateurs, sous la forme `organisation:personne` |
| `AI_PROVIDER`, `ANTHROPIC_API_KEY`, `AI_MODEL` | Agent IA (facultatif) |
| `AUTH_DEV_LOGIN` | Identités fictives, test local uniquement |

Le premier super-administrateur est désigné par configuration, jamais par le
premier inscrit. Il gère les établissements **sans accès au contenu de leurs
dossiers** : la base elle-même le lui refuse.

## Architecture

- **Next.js 16** (App Router, React 19, TypeScript), Tailwind CSS 4.
- **PostgreSQL** avec migrations SQL lisibles (`db/migrations`), sans ORM.
- **Isolation** : chaque transaction passe par `withDb()` (`src/server/db.ts`),
  qui endosse le rôle restreint `ps_app` et fixe l'utilisateur et l'établissement
  actifs. Les politiques RLS de `0003_isolation.sql` n'exposent que les lignes de
  cet établissement. Les tables d'historique (versions, événements, journal) sont
  en ajout seul.
- **Services métier** indépendants de Next.js (`src/server/services`), règles
  pures dans `src/domain` (budget, circuit, complétude, circulaire).
- **Aucun cache partagé** : les pages dépendent de la session ; « Cache
  Components » est volontairement désactivé et les réponses sont `no-store`.
- **IA** : interface de fournisseur (`src/server/ai`), premier connecteur Claude,
  gabarit local de secours. Seules les informations destinées aux familles sont
  transmises : jamais de liste d'élèves, de notes internes, de visas ni de détail
  du budget. Le contenu de la fiche est traité comme des données, pas comme des
  instructions.

```
db/migrations/      schéma, circuits, politiques d'isolation
src/domain/         règles pures (budget, circuit, fiche, dates, circulaire)
src/server/         base, authentification, services métier, IA, jeu fictif
src/app/            pages et actions serveur
src/components/     composants d'interface
tests/              unitaires, intégration (base réelle), navigateur
```

## Réglages retenus par défaut (tous réversibles)

Le cahier des charges laissait ces points ouverts ; ils se modifient sans
migration lourde.

| Sujet | Réglage retenu |
|---|---|
| Création d'une fiche | Réservée au rôle « Enseignant » |
| Brouillon jamais déposé | Visible de l'organisateur, des coorganisateurs et des accompagnateurs |
| Dossier déposé | Lisible par l'organisateur, les coorganisateurs, les accompagnateurs, le chef d'établissement, le service financier, la direction des cycles concernés et toute personne nommée sur une étape ; les autres voient seulement le créneau au calendrier |
| Équipe du projet | Organisateur et coorganisateurs : ils modifient la fiche, ne décident d'aucune étape et ne touchent pas à la section financière |
| Section financière | Modifiable par le service financier ; lignes lisibles par qui peut ouvrir le dossier ; notes réservées à la finance, à la direction et au chef d'établissement |
| Choix d'une règle | La plus précise l'emporte (type, puis cycle, puis budget) ; à égalité, examen explicite |
| Examen explicite | Passe par le circuit par défaut, avec commentaire obligatoire |
| Nouvelle soumission | Sans changement de type, dates, public ou coût : retour direct au demandeur, visas antérieurs conservés. Sinon, circuit recalculé |
| Relance | Possible après 3 jours (modifiable par établissement) |
| « Période chargée » | Repère indicatif à partir de 3 actions le même jour |
| Session | 12 heures ; jeton opaque, seule son empreinte est stockée |
| Logo | Stocké en base, 300 Ko au plus, servi aux seuls membres connectés |
| Devises | Totaux devise par devise, aucune conversion |
| Fuseau | `Asia/Beirut` par défaut, modifiable par établissement |
| Modèle d'IA | `claude-opus-5-5`, modifiable avec `AI_MODEL` |

## Mise en ligne et services payants

Rien n'est déployé. Points d'attention avant une mise en ligne :

- **Hébergement de l'application** (par exemple Vercel) : selon l'offre retenue,
  un usage professionnel est généralement **payant**.
- **Base PostgreSQL hébergée** (par exemple Supabase) : offre gratuite limitée,
  puis **payante**. L'application a besoin de deux comptes : un propriétaire pour
  les migrations, et un compte applicatif sans privilège qui endosse `ps_app`.
  Adaptez `db/init/00_roles.sql` (mots de passe forts) et mettez
  `DATABASE_SSL=require`.
- **API Claude** (facultative) : **facturée à l'usage**. Sans clé, l'application
  reste entièrement utilisable avec le gabarit « Généré sans IA ».
- **Microsoft Entra ID** : l'enregistrement d'une application ne demande pas de
  licence supplémentaire pour une organisation qui utilise déjà Microsoft 365.
- **Nom de domaine** : à votre charge si vous en souhaitez un.

En production, définissez `NODE_ENV=production`, ne définissez pas
`AUTH_DEV_LOGIN`, et n'exécutez jamais `npm run db:seed`.

## Feuille de route

Ces fonctions **ne sont pas développées** et n'apparaissent donc pas dans
l'interface.

**Deuxième lot** — agent IA complet (autres commandes, autres documents), export
Word et PDF, tâches collaboratives, pièces jointes privées, règles avancées du
calendrier (périodes sensibles ou bloquées), vie scolaire, relances par e-mail,
délégation ou réaffectation d'une étape en cas d'absence.

**Troisième lot** — communication, médiathèque privée, évaluation, statistiques,
bilans, recherche dans les archives, archivage de fin d'année.

À étendre à chaque nouveau module : les tests d'isolation entre établissements
(pièces, exports, statistiques, requêtes IA).
