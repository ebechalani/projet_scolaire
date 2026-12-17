# Projets scolaires

Application web multi-établissements de gestion des projets scolaires. Une **fiche
action** saisie une seule fois alimente le calendrier, les validations, le budget
et les courriers. Chaque établissement dispose d'un espace strictement séparé.

Ce dépôt contient les **deux premiers lots**.

- **Premier lot** : inscription et approbation des écoles, connexion
  Microsoft 365, rôles et isolation, calendrier, fiche action, budget simple,
  circuits de validation configurables, notifications internes.
- **Deuxième lot** : agent du dossier (« Préparer un document », « Proposer les
  tâches », « Vérifier le dossier »), export Word et PDF, tâches collaboratives,
  pièces jointes privées, périodes sensibles ou bloquées, vie scolaire,
  notifications par e-mail.

La suite figure dans la [feuille de route](#feuille-de-route).

## Sommaire

- [Démarrage rapide](#démarrage-rapide)
- [Reproduire la démonstration](#reproduire-la-démonstration)
- [Tests et vérifications](#tests-et-vérifications)
- [État des deux premiers lots](#état-des-deux-premiers-lots)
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

Si votre base locale date du premier lot, réinstallez le jeu de démonstration
pour obtenir les données du deuxième lot (périodes, modèles de tâches, atelier
de Léa Martin) — **cela efface la base locale** :

```bash
npm run db:reset
```

```bash
npm run db:seed
```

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
6. **Karim** : onglet *Documents → Préparer un document* (circulaire aux
   parents, choix par défaut). Sans clé d'IA, le texte porte la mention « Généré
   sans IA » ; il annonce 10 USD par élève et ne reprend ni notes internes ni
   part de l'établissement. Intégrez-le au dossier.
7. **Sarah Mansour** (école B) : le lien direct du dossier répond « page
   introuvable » ; la fiche n'apparaît ni dans ses listes ni dans son calendrier.
   **Paul Visiteur** ne voit aucun dossier.

8. **Karim**, dans la circulaire enregistrée : remplacez « mercredi 10 février »
   par « mardi 9 février », enregistrez, puis *Documents → Vérifier le dossier*.
   Le rapport signale une contradiction de date en montrant les deux valeurs.
   Les boutons *Word* et *PDF* exportent le courrier avec l'en-tête de l'école
   et la mention « Projet » tant qu'il n'est pas finalisé.
9. **Karim** : onglet *Tâches → Proposer les tâches*. Chaque proposition se
   modifie, s'écarte ou s'accepte ; choisissez **Sami Rahme** comme responsable
   et acceptez. Avant l'acceptation, rien n'apparaît chez Sami ; après, la tâche
   figure dans son menu *Mes tâches* et dans ses notifications, sans qu'il
   puisse ouvrir le dossier.
10. **Karim** : *Documents → Pièces jointes*, joignez un fichier (4 Mo au plus).
    Son lien, comme les exports, répond « introuvable » pour toute personne non
    autorisée.
11. **Léa Martin** : nouvelle fiche, intervention pour la **Tle A** le 9 février
    2027. Le récapitulatif indique « Dépôt impossible — Période bloquée : Examens
    blancs de terminale ». La sortie de quatrième de Karim, la même semaine, n'a
    pas été bloquée. **Nadine Khoury** : *Paramètres → Périodes du calendrier →
    Dérogations nominatives → Accorder* à Léa, avec un motif. Léa peut alors
    déposer ; la dérogation figure dans l'historique du dossier.
12. **Sami Rahme** : menu *Vie scolaire*. L'« Atelier théâtre-forum » validé de
    Léa signale deux cours perturbés. « Remplacement prévu » exige une précision
    saisie par la vie scolaire ; Léa en est informée.
13. **Nadine Khoury** : *Paramètres → E-mails*. Sans service d'envoi configuré,
    la page l'indique et les notifications restent dans l'application.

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
| Deuxième lot à travers les services et la base réelle : scénario 7 (courrier resté au 9 février, document « À revérifier », tâche attribuée seulement après confirmation), données transmises à l'IA, tâches, périodes et dérogations, pièces jointes, exports, vie scolaire, e-mails (transport factice), isolation RLS des sept nouvelles tables | `tests/integration/lot2.test.ts` |
| Lecture des dates, heures et montants d'un texte, transitions des tâches, périodes, rendu Word et PDF, construction des e-mails | `tests/unit/lot2.test.ts` |
| Scénarios 1 à 7 dans le navigateur : inscription, circuits, fiche, chevauchement, trois visas, documents, vérification, tâches, pièces, exports, liens directs entre écoles, période bloquée et dérogation, vie scolaire | `tests/e2e/parcours.spec.ts` |

Dernière exécution : 103 tests unitaires et d'intégration et 4 parcours de
navigateur réussis, typage, analyse statique et compilation de production sans
erreur.

Du scénario 7, il reste la dernière partie (« le projet réalisé n'est compté
qu'une seule fois dans le bilan malgré deux coorganisateurs ») : elle dépend des
bilans du troisième lot.

## État des deux premiers lots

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

Deuxième lot :

- **« Préparer un document »** : circulaire aux parents, message court aux
  familles, note au personnel ou programme ; rédaction à la main, copier-coller
  et correction ; informations utiles affichées à côté de l'éditeur ; « [à
  compléter] » pour toute information absente ; rien n'est ajouté au dossier
  sans accord ; versions enregistrées. Les documents pour les familles ne
  reprennent ni notes internes, ni visas, ni détail du budget ; les cours
  perturbés ne figurent que dans la note au personnel.
- **« Proposer les tâches »** : propositions selon le type d'action et la fiche
  (par exemple réserver la salle, préparer le support et vérifier le programme
  pour un voyage avec réunion des parents), ou reprises des modèles de
  l'établissement. Chaque proposition se modifie, s'écarte ou s'accepte ; aucun
  collègue n'est prévenu avant l'acceptation.
- **« Vérifier le dossier »** : contrôle déterministe, sans IA, des dates,
  horaires, classes, lieu, rendez-vous et tarif de chaque document par rapport
  à la fiche, avec les deux valeurs côte à côte. Un document dont la fiche a
  changé est marqué « À revérifier » sans que son texte soit modifié.
- **Fiche action conforme au formulaire papier de l'établissement** : mêmes
  rubriques et mêmes intitulés (« Pourquoi ? », « Axe relatif du PE »,
  « Objectifs visés du PE », « Objectifs de l'action », « Parcours et ODD
  visés », « Pour qui ? », « Quoi ? Comment ? Où ? Quand ? », « Matériels »,
  « Besoins en informatique », « Moyens financiers nécessaires », « Critères
  d'évaluation »). Les objectifs du projet d'établissement sont une liste
  paramétrable, comme les axes (*Paramètres → Listes de référence*). L'export
  Word et PDF de la fiche reprend la mise en page du formulaire : tableau des
  rubriques, « Partie réservée au service financier » (recettes, dépenses,
  remarques), une case par visa du circuit (« Validé », « Refusé »,
  « Signature », « Date ») et « Si refus, raison(s) de la décision ». Les
  rubriques propres à l'application (transport, cours perturbés, etc.)
  s'ajoutent dans le groupe correspondant lorsqu'elles sont renseignées.
- **Exports** Word (.docx, modifiable) et PDF de la fiche et de chaque document,
  avec l'en-tête et le logo de l'établissement ; mention « Projet » sur tout
  document non finalisé ; impression.
- **Tâches** : responsable, échéance, validateur facultatif (jamais le
  responsable lui-même), commentaires, états « À faire », « En cours », « À
  vérifier », « Terminée » ; progression et retards ; vue personnelle « Mes
  tâches » toutes actions confondues ; modèles par établissement, à relire avant
  affectation.
- **Pièces jointes privées** : téléchargement réservé aux personnes autorisées
  à ouvrir le dossier, contrôle du type réel du fichier, jamais transmises à l'IA.
- **Périodes sensibles ou bloquées** : pour toute l'école, certains niveaux ou
  certains types d'action, avec motif. Une période sensible alerte ; une période
  bloquée empêche le dépôt, sauf dérogation nominative accordée par
  l'administration, journalisée et rappelée dans l'historique du dossier.
- **Vie scolaire** : cours perturbés saisis dans la fiche (créneau, classe,
  enseignant, besoin de remplacement) ; la vie scolaire des cycles concernés est
  prévenue à la validation ; seul un membre de la vie scolaire peut indiquer
  « remplacement prévu », avec une précision obligatoire.
- **E-mails** : file d'envoi par établissement, activable par l'administration,
  préférence personnelle de chaque membre, sans doublon, trois tentatives au
  plus, échecs affichés et relançables ; le message reprend la notification
  et renvoie vers le dossier sécurisé, sans pièce jointe.

**Développé, mais vérifié uniquement contre une simulation**

- **Connexion Microsoft 365** : l'intégration réelle est en place (OpenID Connect,
  bibliothèque `oauth4webapi`). Elle est testée contre un émetteur simulé en
  local. Elle n'a **jamais été exercée contre Microsoft** : il faut pour cela
  l'enregistrement décrit dans [`docs/microsoft-entra.md`](docs/microsoft-entra.md).
- **Connecteur API Claude** (rédaction des documents, propositions de tâches,
  reformulation d'une sélection) : écrit avec le SDK officiel et couvert par le
  typage, mais **jamais appelé** (aucune clé n'était disponible, et les tests
  interdisent tout envoi externe). Ce qui est vérifié : les données réduites
  remises au connecteur, le traitement de ses réponses avec un fournisseur
  factice, et le repli « Généré sans IA ». Sans clé, la reformulation d'une
  sélection n'est pas proposée.
- **Envoi d'e-mails par SMTP** : écrit avec `nodemailer`, vérifié avec un
  transport factice (file d'envoi, doublons, échecs, nouvelles tentatives).
  **Aucun message n'a été envoyé à un vrai serveur.**
- **Tâche planifiée** `POST /api/cron` : vérifiée par la compilation, jamais
  appelée par un planificateur réel.
- `docker-compose.yml` et `db/init/00_roles.sql` : fournis mais non exécutés dans
  l'environnement de développement (PostgreSQL y était installé directement).
- Hébergement Vercel / Supabase : l'application est conçue pour y être compatible,
  aucun déploiement n'a été fait.

**Simulé, uniquement en test local**

- `EMAIL_PROVIDER=console` : le message est écrit dans le journal du serveur au
  lieu d'être envoyé. Ce mode est refusé en production.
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
5. Facultatif : un service d'envoi d'e-mails (`EMAIL_PROVIDER=smtp`, `SMTP_*`,
   `EMAIL_FROM`), puis l'activation dans *Paramètres → E-mails* de chaque
   établissement.
6. Facultatif : un planificateur qui appelle `POST /api/cron` une fois par jour
   avec `CRON_SECRET`. Sans lui, le contrôle des retards et les envois se font
   au fil de l'utilisation de l'application.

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
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | E-mails de notification (facultatif) |
| `CRON_SECRET` | Jeton de la tâche planifiée `/api/cron` (facultatif, 16 caractères au moins) |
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
  gabarits et règles locales de secours. Les données sont réduites **avant**
  tout appel (`src/server/ai/payload.ts`) : jamais de liste d'élèves, de pièces
  jointes, de notes internes, de visas ni de détail du budget. Le contenu de la
  fiche est traité comme des données, pas comme des instructions. Les échéances
  des tâches proposées sont calculées par l'application, pas par le modèle.
- **Exports** : un modèle de document commun (`src/domain/export.ts`) rendu en
  Word (`docx`) et en PDF (`pdfkit`), servi par des routes authentifiées.
- **E-mails** : la table des notifications sert de file d'envoi ; l'envoi a lieu
  après la réponse à l'utilisateur, ou par la tâche planifiée.

```
db/migrations/      schéma, circuits, politiques d'isolation, tables du deuxième lot
src/domain/         règles pures (budget, circuit, fiche, dates, rédaction,
                    vérification, tâches, périodes, export)
src/server/         base, authentification, services métier, IA, exports,
                    e-mails, jeu fictif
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
| « Journée chargée » | Repère indicatif à partir de 3 actions le même jour |
| Session | 12 heures ; jeton opaque, seule son empreinte est stockée |
| Logos | Stockés en base, 300 Ko au plus chacun, type réel du fichier contrôlé, servis aux seuls membres connectés de l'établissement |
| Devises | Totaux devise par devise, aucune conversion |
| Fuseau | `Asia/Beirut` par défaut, modifiable par établissement |
| Modèle d'IA | `claude-opus-5-5`, modifiable avec `AI_MODEL` |
| Pièces jointes | Stockées dans PostgreSQL, derrière les mêmes politiques d'isolation ; 4 Mo par fichier, 25 par dossier ; pdf, docx, xlsx, pptx, odt, ods, png, jpg, txt, csv. Retrait possible tant que la fiche est modifiable. Un stockage objet privé pourra les remplacer sans changer l'interface |
| Tâches | Gérées par l'équipe du projet ; le responsable et le validateur changent l'état ; le responsable voit sa tâche sans accéder au dossier |
| Période bloquée | La dérogation est accordée par l'administrateur local, à une personne, pour une période. Une période limitée à des niveaux n'est qu'une alerte tant que la fiche ne désigne aucune classe |
| Vie scolaire | Consultation par la vie scolaire, la direction et l'administration ; saisie par la vie scolaire seule |
| Vérification du dossier | Entièrement déterministe ; porte sur les documents rédigés dans l'application, pas sur le contenu des pièces jointes |
| Fiche exportée | Document interne, présenté comme le formulaire papier : elle comprend les notes internes, pour les seules personnes qui peuvent déjà ouvrir le dossier. Les remarques du service financier n'y figurent que pour la finance, la direction et le chef d'établissement |
| Cases de visa de la fiche exportée | Une case par étape du circuit de la version en cours. Une case n'est cochée et « signée » que si la décision a été prise dans l'application : la signature est la mention du visa électronique (nom et date), pas une signature manuscrite. Les cases en attente restent vides et peuvent être signées à la main |
| Partie financière de la fiche exportée | Recettes et dépenses du service financier dès qu'il a saisi sa section ; sinon, déduites des besoins de l'organisateur, avec une mention qui le précise |
| En-tête des documents | Logo de l'établissement à gauche et, s'il est fourni, second logo à droite (réseau, partenaire, homologation), réglé dans *Paramètres → Établissement*. Un seul fichier par emplacement : plusieurs logos côte à côte se réunissent dans une même image. PNG ou JPEG pour les exports Word et PDF (une image WebP ne s'affiche qu'à l'écran) |
| E-mails | Désactivés par défaut dans chaque établissement ; chaque membre peut les refuser pour lui-même |
| Retards | Une seule notification par tâche en retard (une nouvelle si l'échéance est modifiée) ; contrôle quotidien |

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
- **Envoi d'e-mails** (facultatif) : un service SMTP est en général **payant**
  au-delà d'un petit volume. Sans lui, les notifications restent dans
  l'application.
- **Tâche planifiée** (facultative) : selon l'hébergeur, la planification peut
  dépendre de l'offre souscrite.
- **Microsoft Entra ID** : l'enregistrement d'une application ne demande pas de
  licence supplémentaire pour une organisation qui utilise déjà Microsoft 365.
- **Nom de domaine** : à votre charge si vous en souhaitez un.

En production, définissez `NODE_ENV=production`, ne définissez pas
`AUTH_DEV_LOGIN`, et n'exécutez jamais `npm run db:seed`.

## Feuille de route

Ces fonctions **ne sont pas développées** et n'apparaissent donc pas dans
l'interface.

**Reste du deuxième lot, reporté** — délégation ou réaffectation d'une étape de
validation en cas d'absence ; demande de dérogation déposée depuis la fiche
(aujourd'hui, l'enseignant la demande à l'administration, qui l'accorde dans les
paramètres) ; prise en compte du contenu des pièces jointes par « Vérifier le
dossier ».

**Troisième lot** — communication, médiathèque privée, évaluation, statistiques,
bilans, recherche dans les archives, archivage de fin d'année.

À étendre à chaque nouveau module : les tests d'isolation entre établissements
(statistiques, médias, recherche). Ils couvrent déjà les pièces, les exports,
les tâches et les données transmises à l'IA.
