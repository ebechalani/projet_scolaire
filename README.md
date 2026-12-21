# Projets scolaires

Application web multi-établissements de gestion des projets scolaires. Une **fiche
action** saisie une seule fois alimente le calendrier, les validations, le budget
et les courriers. Chaque établissement dispose d'un espace strictement séparé.

Ce dépôt contient les **trois lots** du cahier des charges.

- **Premier lot** : inscription et approbation des écoles, connexion
  Microsoft 365, rôles et isolation, calendrier, fiche action, budget simple,
  circuits de validation configurables, notifications internes.
- **Deuxième lot** : agent du dossier (« Préparer un document », « Proposer les
  tâches », « Vérifier le dossier »), export Word et PDF, tâches collaboratives,
  pièces jointes privées, périodes sensibles ou bloquées, vie scolaire,
  notifications par e-mail.
- **Troisième lot** : bilan après l'action, médiathèque privée et demandes au
  service communication, statistiques détaillées avec export CSV et bilan
  annuel, recherche dans les archives, archivage par année et duplication d'un
  projet.

Depuis la relecture de la plateforme en réunion d'équipe se sont ajoutés : les
**événements de l'établissement** et leur programme chronologique, la **liste de
contrôle** préparée d'office à partir de la fiche, le dépôt d'une fiche dont la
**date reste à confirmer**, les compétences et les besoins de communication à
cocher, le **visa de la vie scolaire** dans les circuits, et un second
connecteur d'IA, **Gemini** (voir [`docs/agent-ia.md`](docs/agent-ia.md)).

Ce qui reste à faire figure dans la [feuille de route](#feuille-de-route).

## Sommaire

- [Démarrage rapide](#démarrage-rapide)
- [Reproduire la démonstration](#reproduire-la-démonstration)
- [Tests et vérifications](#tests-et-vérifications)
- [État des trois lots](#état-des-trois-lots)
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
| A | Fadi Sleiman | Proviseur adjoint |
| A | Sami Rahme | Vie scolaire |
| A | Jad Tabet | Service communication |
| A | Paul Visiteur | Même organisation Microsoft, **aucune autorisation** |
| B — Collège Les Oliviers | Omar Fayad, Sarah Mansour, Yara Karam | Administrateur et chef d'établissement, enseignante, direction |
| Nouvel établissement | Tarek Salameh | Demandeur (École du Littoral, en attente) |

Si votre base locale date d'un lot précédent, réinstallez le jeu de démonstration
pour obtenir les données des deuxième et troisième lots (périodes, modèles de
tâches, atelier de Léa Martin, action réalisée « Nettoyage du littoral » avec
son bilan, ses deux images fictives et sa demande de communication) — **cela
efface la base locale** :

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

14. **Karim** : menu *Archives*, mots-clés « plastiques littoral ». L'action
    réalisée « Nettoyage du littoral et tri des déchets » (portée avec Léa
    Martin) est retrouvée : le mot « plastiques » ne figure que dans son bilan.
    Ouvrez-la, onglet *Bilan* : participation, indicateur, observations, pistes
    d'amélioration, et l'emplacement du compte rendu de formation.
15. **Karim**, onglet *Communication* du dossier : deux images fictives, l'une
    « Diffusion autorisée », l'autre « Privé ». Déposez une image : elle est
    privée. *Droits de diffusion* exige les canaux, le fondement et une
    confirmation explicite. Dans « Nouvelle demande », un média privé ne peut
    pas être coché.
16. **Jad Tabet** (service communication) : menu *Communication*, le calendrier
    éditorial classe les demandes par échéance et par état. Ouvrez la demande :
    il voit le texte et le seul média autorisé, pas le dossier (l'adresse du
    dossier lui répond « introuvable »). « Indiquer la publication » est refusé
    tant que la case de contrôle des droits n'est pas cochée.
17. **Karim** ou **Hala Farah** : menu *Statistiques*. L'action portée par Karim
    et Léa compte **une fois** dans le total et apparaît sur la ligne de chacun
    dans « Par enseignant ». Essayez les filtres, « Exporter le détail (CSV
    pour Excel) » et « Bilan annuel » (texte rédigé à partir des chiffres,
    exportable en Word et PDF).
18. **Karim** : *Archives → Dupliquer*. Le brouillon « (copie) » reprend le
    contenu, sans dates, visas, tâches terminées, pièces, bilan ni médias.
19. **Nadine Khoury** : *Paramètres → Années scolaires → Archivage par année →
    Archiver les dossiers clos*. Chez Karim, le dossier quitte *Fiches action*,
    reste dans *Archives* avec la mention « Archivé » et n'est plus modifiable.
    « Désarchiver » annule l'opération.
20. **Nadine Khoury** : *Paramètres → Listes de référence*, ajoutez l'événement
    « Semaine de la francophonie ». *Paramètres → Circuits de validation →
    Ajouter une règle* : type « Action ou événement », étape 1 « Vie scolaire »
    (libellé « Validation des dates »), étape 2 « Proviseur adjoint », étape 3
    « Georges Nassar ». *Paramètres → Agent IA* indique « Non branché ».
21. **Karim** : menu *Événements → Semaine de la francophonie → Nouvelle fiche
    action*. Choisissez « Action ou événement », cochez une compétence, puis,
    dans « Quoi ? », cochez **Date non encore connue** et indiquez « courant
    mars ». Dans « Moyens », cochez « Affiche » et « Note d'information
    interne ». Déposez : le récapitulatif annonce une validation de principe.
22. **Sami Rahme** (vie scolaire), puis **Fadi Sleiman**, puis **Georges
    Nassar** : chacun ne peut décider qu'à son tour, onglet *Validations*.
23. **Karim** : onglet *Liste de contrôle*. Les propositions sont déjà là
    (« Fixer la date de l'action », « Faire réaliser l'affiche »…) ; « Tout
    accepter » les crée. Menu *Événements* : l'action figure sous « Date à
    confirmer » ; « Rédiger le programme » propose le texte, sans IA.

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
| Troisième lot à travers les services et la base réelle : fin du scénario 7 (action réalisée à deux coorganisateurs comptée une fois), bilan, médias privés et droits de diffusion, cycle « À préparer / Prêt / Publié », filtres, export CSV, bilan annuel, recherche, archivage, duplication ; isolation entre écoles des médias, demandes, statistiques, exports et archives | `tests/integration/lot3.test.ts` |
| Calcul des statistiques (comptage unique, coûts par devise, délais), CSV et protection contre les formules, rédaction du bilan annuel, contrôle des droits, recherche sans accents, retrait des métadonnées JPEG et PNG | `tests/unit/lot3.test.ts` |
| Mise en ligne : chiffrement imposé pour une base hébergée (un paramètre de l'URL ne peut pas l'affaiblir), tâche planifiée en GET et POST (fermée sans jeton, jeton refusé dans l'adresse), contrôle du compte de l'application à la migration (absent, propriétaire, trop puissant) | `tests/unit/deploiement.test.ts`, `tests/integration/deploiement.test.ts` |
| Rôle « Proviseur adjoint » : attribution et retrait, étape de visa, lecture des dossiers déposés mais d'aucun brouillon, jamais de validation de sa propre demande, pas d'annulation, consultation du suivi de la vie scolaire sans saisie, isolation entre écoles, refus par la base d'un rôle inconnu | `tests/integration/proviseur-adjoint.test.ts` |
| Import groupé de membres : lecture d'une liste collée, aperçu sans effet, autorisation des seules personnes cochées, droits existants inchangés, journal, expiration et abandon, réservé à l'administrateur local, isolation RLS entre écoles ; lecture d'un annuaire **simulé** (pagination, invités et sous-groupes écartés, plafond de 300, jeton jamais envoyé à un autre serveur) ; parcours complet par les routes (autorisations demandées, même compte et même organisation exigés, refus de consentement) | `tests/unit/import-membres.test.ts`, `tests/integration/import-membres.test.ts` |
| Suites de la réunion de relecture : circuit « vie scolaire (dates) → proviseur adjoint → personne nommée du service financier », vie scolaire limitée à ses cycles et sans accès hors de ses étapes, jamais de visa sur sa propre demande ; fiche à date à confirmer (dépôt, absence du calendrier, réalisation refusée, révision puis circuit relancé) ; événements (rattachement, références d'une autre école écartées, regroupement chronologique, brouillons réservés à leur équipe, isolation entre écoles jusque dans la base) ; programme et liste de contrôle avec et sans IA, données transmises ; connecteur Gemini contre un service **simulé en local** (clé dans un en-tête, réponse JSON, refus expliqués, repli sans IA) | `tests/unit/suivi-reunion.test.ts`, `tests/integration/suivi-reunion.test.ts` |
| Suppression définitive d'une fiche (administrateur local seulement, motif obligatoire, refus identique pour une fiche d'une autre école, dossier entièrement emporté, journal propre à l'école, organisateur prévenu, liste sans contenu des dossiers), troisième logo (réglage, isolation, exports à un, deux et trois logos, placement), arrivée directe avec un seul établissement et choix explicite avec plusieurs | `tests/integration/suppression-logos-acces.test.ts` |
| Scénarios 1 à 7 dans le navigateur : inscription, circuits, fiche, chevauchement, trois visas, documents, vérification, tâches, pièces, exports, liens directs entre écoles, période bloquée et dérogation, vie scolaire ; troisième lot : bilan, dépôt d'un média et droits, demande publiée par le service communication, statistiques, CSV, bilan annuel, duplication, archivage, liens directs refusés à l'école B ; import d'une liste collée de membres ; suites de la réunion (événement et circuit paramétrés depuis l'interface, fiche à date à confirmer, trois visas dans l'ordre, liste de contrôle acceptée en une fois, programme de l'événement, refus à l'école B)  ; entrée directe sans choix de l'espace, suppression d'un brouillon par l'administratrice sans accès au dossier, notification à l'organisateur, troisième logo | `tests/e2e/parcours.spec.ts` |

Dernière exécution : 250 tests unitaires et d'intégration et 8 parcours de
navigateur réussis, typage, analyse statique et compilation de production sans
erreur.

## État des trois lots

**Fonctionne et vérifié par des tests automatisés**

- Inscription d'un établissement, complément, refus motivé, approbation ; aucun
  accès aux projets avant approbation.
- Espaces strictement séparés : politiques d'isolation PostgreSQL (RLS) sur toutes
  les tables métier, contrôle des droits à chaque lecture et écriture, réponse
  « introuvable » pour un dossier d'une autre école ou non autorisé.
- Rôles locaux, autorisation nominative des membres, journal des changements de
  droits et des décisions.
- **Import groupé de membres** (*Paramètres → Membres → Importer plusieurs
  personnes*) : l'administrateur local colle une liste d'adresses, vérifie
  l'aperçu, coche les personnes et choisit leurs rôles. Rien n'est autorisé
  avant cette confirmation ; chaque personne reçoit ensuite sa propre
  autorisation nominative, comme si elle avait été saisie à la main.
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

Suites de la réunion de relecture :

- **Événements de l'établissement** : l'administrateur local les saisit une fois
  (*Paramètres → Listes de référence*), chaque fiche s'y rattache par un menu
  déroulant, donc toujours sous le même nom. La page *Événements* regroupe les
  actions de chacun dans l'ordre chronologique et rédige son **programme** ; le
  calendrier se filtre par événement.
- **Liste de contrôle** (onglet du dossier, ex-« Tâches ») : préparée d'office à
  partir de ce que la fiche contient (transport, matériel, locaux, besoins de
  communication cochés, cours perturbés, date à fixer…). L'équipe relit, modifie
  ou écarte, puis accepte une à une ou **toutes d'un coup** ; rien n'existe et
  personne n'est prévenu avant cet accord.
- **Date à confirmer** : une fiche se dépose pour une validation de principe en
  indiquant la période envisagée. Elle n'apparaît pas au calendrier et ne peut
  pas être déclarée réalisée ; une fois la date fixée, l'équipe ouvre une
  révision et la fiche repasse par le circuit.
- **Fiche** : date de préparation choisie dans un calendrier, compétences et
  besoins de communication à cocher (plusieurs choix), éléments pour la note
  d'information interne repris dans la note au personnel et jamais dans les
  documents des familles.
- **Visa de la vie scolaire** : la vie scolaire (CPE) peut porter une étape d'un
  circuit, par exemple « Validation des dates » en premier, avant le proviseur
  adjoint puis le service financier ou une personne nommée de ce service.
- **Paramètres → Agent IA** : état du branchement, ce qui est transmis, et essai
  de connexion sans aucune donnée de l'établissement.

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

**Troisième lot — fonctionne et vérifié par des tests automatisés**

- **Bilan** (onglet du dossier) : court et facultatif — participation,
  indicateur mesurable, observations, pistes d'amélioration. Il s'ouvre quand
  l'équipe a confirmé la réalisation ; la clôture ne l'exige pas. Un compte
  rendu de formation peut y être joint.
- **Médiathèque privée** : photos (JPEG, PNG) et supports (PDF, Word,
  PowerPoint) déposés dans le dossier, visibles de la seule équipe du projet.
  Les métadonnées des images (lieu, appareil, auteur) sont retirées à
  l'enregistrement. Les droits de diffusion se déclarent média par média :
  canaux, fondement, confirmation explicite, auteur et date tracés. Les retirer
  rend le média de nouveau privé et prévient le service communication s'il
  avait été publié.
- **Communication** : depuis le dossier validé, l'équipe adresse une demande
  (texte, canaux, échéance, médias autorisés uniquement). Le service
  communication a son calendrier éditorial, les états « À préparer », « Prêt »,
  « Publié » et les besoins exprimés dans les fiches validées. La publication
  exige une case de contrôle des droits **et** un contrôle par le serveur :
  canaux demandés par l'équipe, médias autorisés pour chacun de ces canaux.
  L'application ne publie rien elle-même : le service consigne la publication
  qu'il a faite.
- **Statistiques** : filtres par année, période, type, statut, cycle, niveau,
  classe, enseignant, discipline, axe, parcours, ODD et formation ; actions
  proposées, validées, réalisées ; coûts école et familles devise par devise ;
  durée entre dépôt et décision ; une action à plusieurs enseignants compte une
  fois. Détail des fiches, export CSV pour Excel, bilan annuel rédigé sans IA à
  partir des seuls chiffres calculés (Word et PDF).
- **Archives** : recherche par année, mots-clés (sans accents ni majuscules) et
  filtres dans les dossiers clos ou archivés. Versions, documents et décisions
  restent consultables. Archivage par année par l'administrateur local,
  réversible et journalisé ; un dossier archivé n'est plus modifiable.
- **Duplication** : nouveau brouillon sans visas, dates, tâches terminées,
  pièces, documents, bilan, suivi financier ni médias.
- **Isolation** : médias, demandes, statistiques, exports, bilan annuel et
  recherche ne renvoient rien d'un autre établissement, y compris par lien
  direct ; politiques RLS sur les quatre nouvelles tables.

**Développé, mais vérifié uniquement contre une simulation**

- **Connexion Microsoft 365** : l'intégration réelle est en place (OpenID Connect,
  bibliothèque `oauth4webapi`). Elle est testée contre un émetteur simulé en
  local. Elle n'a **jamais été exercée contre Microsoft** : il faut pour cela
  l'enregistrement décrit dans [`docs/microsoft-entra.md`](docs/microsoft-entra.md).
- **Import depuis un groupe Microsoft 365** : écrit contre Microsoft Graph
  (lecture seule, autorisations déléguées `GroupMember.Read.All` et
  `User.ReadBasic.All`, demandées uniquement pendant l'import). Vérifié par des
  tests automatisés et dans le navigateur contre un annuaire **simulé en
  local** ; **jamais exercé contre Microsoft**. Il exige que l'administrateur
  Microsoft 365 de l'établissement accorde ces autorisations
  ([`docs/microsoft-entra.md`](docs/microsoft-entra.md), section 5). Les boutons
  n'apparaissent que si la connexion Microsoft est configurée.
- **Connecteur Gemini** (Google) : écrit contre l'interface REST publique
  (`generateContent`), vérifié par des tests automatisés contre un service
  **simulé en local** ; **aucune rédaction réelle vérifiée** (le service réel n'a
  été sollicité qu'avec une clé volontairement fausse, pour lire son refus). Une
  clé mal recopiée est signalée comme telle. Le nom de modèle par
  défaut, la disponibilité de l'offre gratuite depuis la région du serveur et
  ses quotas ne peuvent être confirmés que par l'essai de connexion, avec votre
  clé ([`docs/agent-ia.md`](docs/agent-ia.md)).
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
- **Tâche planifiée** `/api/cron` (GET ou POST) : vérifiée par des tests
  automatisés (jeton exigé, réponse sans donnée métier), jamais appelée par un
  planificateur réel.
- `docker-compose.yml` et `db/init/00_roles.sql` : fournis mais non exécutés dans
  l'environnement de développement (PostgreSQL y était installé directement).
- **Mise en ligne Vercel + Neon** : le dépôt est préparé
  ([guide](docs/deploiement-vercel-neon.md)) et l'étape de construction a été
  essayée en local — mise à jour de la base sur une base neuve, garde-fous,
  compilation sans variable, production d'un PDF avec les seuls fichiers
  embarqués. **Aucun déploiement réel n'a été fait** : ni Vercel ni Neon n'ont
  été utilisés.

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
3. Créer les comptes Vercel et Neon et y renseigner les variables, en suivant
   [`docs/deploiement-vercel-neon.md`](docs/deploiement-vercel-neon.md).
4. Facultatif : un agent IA, avec `AI_PROVIDER=gemini` et `GEMINI_API_KEY`, ou
   `AI_PROVIDER=claude` et `ANTHROPIC_API_KEY` (guide et points d'attention :
   [`docs/agent-ia.md`](docs/agent-ia.md)).
5. Facultatif : un service d'envoi d'e-mails (`EMAIL_PROVIDER=smtp`, `SMTP_*`,
   `EMAIL_FROM`), puis l'activation dans *Paramètres → E-mails* de chaque
   établissement.
6. Facultatif : définir `CRON_SECRET` pour ouvrir la tâche planifiée
   quotidienne (sur Vercel, `vercel.json` la déclare déjà). Sans lui, le contrôle
   des retards et les envois se font au fil de l'utilisation de l'application.

Rien n'a été publié et aucun abonnement n'a été créé.

## Configuration

Toutes les variables sont décrites dans [`.env.example`](.env.example) (aucun
secret dans le dépôt ; `.env.local` est ignoré par git).

| Variable | Rôle |
|---|---|
| `APP_URL` | Adresse publique ; sert à l'URI de redirection Microsoft |
| `DATABASE_URL` | Connexion de l'application (compte `ps_runtime`) |
| `DATABASE_MIGRATION_URL` | Connexion propriétaire, pour les migrations uniquement |
| `DATABASE_SSL` | `require` pour une base hébergée ; vide : chiffré dès que la base n'est pas locale ; `disable` : jamais |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_AUTHORITY` | Connexion Microsoft 365 |
| `MICROSOFT_GRAPH_URL` | Adresse de l'annuaire ; à laisser vide (sert aux tests, avec un annuaire simulé) |
| `PLATFORM_ADMINS` | Super-administrateurs, sous la forme `organisation:personne` |
| `AI_PROVIDER`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_MODEL` | Agent IA (facultatif) : `aucun`, `gemini` ou `claude` |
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
- **Statistiques et archives** : une seule requête, bornée par la même règle
  de visibilité que l'ouverture d'un dossier ; les calculs sont des fonctions
  pures (`src/domain/statistiques.ts`). Le bilan annuel n'appelle aucune IA.
- **Médias** : stockés dans PostgreSQL derrière les politiques d'isolation,
  nettoyés de leurs métadonnées (`src/server/media-clean.ts`), servis par une
  route authentifiée qui répond « introuvable » sans droit.
- **E-mails** : la table des notifications sert de file d'envoi ; l'envoi a lieu
  après la réponse à l'utilisateur, ou par la tâche planifiée.

```
db/migrations/      schéma, circuits, politiques d'isolation, tables des lots 2 et 3
src/domain/         règles pures (budget, circuit, fiche, dates, rédaction,
                    vérification, tâches, périodes, export, statistiques,
                    CSV, communication, recherche)
src/server/         base, authentification, services métier, IA, exports,
                    e-mails, jeu fictif
src/app/            pages et actions serveur
src/components/     composants d'interface
tests/              unitaires, intégration (base réelle), navigateur
```

### Interface

- **Navigation** : menu latéral regroupé en trois blocs (travail courant,
  suivi, espace personnel), repliable derrière un bouton « Menu » sur
  téléphone. `src/components/app-nav.tsx`.
- **Couleur de l'établissement** : toutes les teintes d'accent (menu, boutons,
  repères, barres de progression) dérivent de la couleur réglée dans
  *Paramètres → Établissement*. Les jetons sont dans `src/app/globals.css`.
- **Polices** : Inter (texte) et Plus Jakarta Sans (titres), téléchargées à la
  compilation par `next/font` puis servies par l'application elle-même :
  aucun appel à un service tiers depuis le navigateur des utilisateurs.
- **Icônes** : jeu de pictogrammes interne (`src/components/icons.tsx`), sans
  dépendance.
- **Exports Word et PDF de la fiche action** : la mise en page reste calquée
  sur le modèle de fiche de l'établissement ; elle n'est pas concernée par
  l'habillage de l'application.

## Réglages retenus par défaut (tous réversibles)

Le cahier des charges laissait ces points ouverts ; ils se modifient sans
migration lourde.

| Sujet | Réglage retenu |
|---|---|
| Création d'une fiche | Réservée au rôle « Enseignant » |
| Brouillon jamais déposé | Visible de l'organisateur, des coorganisateurs et des accompagnateurs |
| Dossier déposé | Lisible par l'organisateur, les coorganisateurs, les accompagnateurs, le chef d'établissement, le proviseur adjoint, le service financier, la direction des cycles concernés et toute personne nommée sur une étape ; les autres voient seulement le créneau au calendrier |
| Équipe du projet | Organisateur et coorganisateurs : ils modifient la fiche, ne décident d'aucune étape et ne touchent pas à la section financière |
| Proviseur adjoint | Rôle attribuable dans *Paramètres → Membres*. Il peut porter une étape de visa et lit tous les dossiers déposés, comme le chef d'établissement. Il consulte le suivi de la vie scolaire pour tous les cycles, sans pouvoir y saisir un traitement. L'annulation d'une action reste réservée à l'équipe et au chef d'établissement |
| Section financière | Modifiable par le service financier ; lignes lisibles par qui peut ouvrir le dossier ; notes réservées à la finance, à la direction, au proviseur adjoint et au chef d'établissement |
| Choix d'une règle | La plus précise l'emporte (type, puis cycle, puis budget) ; à égalité, examen explicite |
| Examen explicite | Passe par le circuit par défaut, avec commentaire obligatoire |
| Nouvelle soumission | Sans changement de type, dates, public ou coût : retour direct au demandeur, visas antérieurs conservés. Sinon, circuit recalculé |
| Relance | Possible après 3 jours (modifiable par établissement) |
| « Journée chargée » | Repère indicatif à partir de 3 actions le même jour |
| Session | 12 heures ; jeton opaque, seule son empreinte est stockée |
| Logos | Stockés en base, 300 Ko au plus chacun, type réel du fichier contrôlé, servis aux seuls membres connectés de l'établissement |
| Devises | Totaux devise par devise, aucune conversion |
| Fuseau | `Asia/Beirut` par défaut, modifiable par établissement |
| Modèle d'IA | `gemini-flash-latest` avec Gemini, `claude-opus-5-5` avec Claude ; modifiable avec `AI_MODEL` |
| Liste de contrôle | Proposée d'office quand elle est vide ; « Tout accepter » crée les tâches telles qu'affichées, sans responsable tant qu'il n'est pas choisi. L'accord d'un membre de l'équipe reste nécessaire |
| Date à confirmer | Dépôt possible avec une période envisagée ; la fiche reste hors calendrier et ne peut pas être déclarée réalisée. La date se saisit en révision, ce qui relance le circuit |
| Événements | Liste tenue par l'administrateur local. La page d'un événement ne montre que ce que le calendrier montre déjà (intitulé, créneau, classes, lieu) ; les brouillons n'y apparaissent que pour leur équipe et jamais dans le programme. Le programme est une proposition à copier : il n'est ni enregistré ni diffusé |
| Visa de la vie scolaire | Limité aux cycles suivis, comme la direction de cycle. Hors des dossiers dont une étape lui est adressée, la vie scolaire n'ouvre pas les fiches et ne lit jamais les remarques du service financier |
| Compétences | Liste à cocher tenue par l'administrateur local (vide au départ) ; un champ libre permet de préciser |
| Besoins de communication | Six cases fixes : affiche, photos, vidéo, circulaire aux familles, note interne, publication |
| Pièces jointes | Stockées dans PostgreSQL, derrière les mêmes politiques d'isolation ; 4 Mo par fichier, 25 par dossier ; pdf, docx, xlsx, pptx, odt, ods, png, jpg, txt, csv. Retrait possible tant que la fiche est modifiable. Un stockage objet privé pourra les remplacer sans changer l'interface |
| Tâches | Gérées par l'équipe du projet ; le responsable et le validateur changent l'état ; le responsable voit sa tâche sans accéder au dossier |
| Période bloquée | La dérogation est accordée par l'administrateur local, à une personne, pour une période. Une période limitée à des niveaux n'est qu'une alerte tant que la fiche ne désigne aucune classe |
| Vie scolaire | Consultation par la vie scolaire, la direction (chef d'établissement, proviseur adjoint, direction du cycle) et l'administration ; saisie par la vie scolaire seule |
| Vérification du dossier | Entièrement déterministe ; porte sur les documents rédigés dans l'application, pas sur le contenu des pièces jointes |
| Fiche exportée | Document interne, présenté comme le formulaire papier : elle comprend les notes internes, pour les seules personnes qui peuvent déjà ouvrir le dossier. Les remarques du service financier n'y figurent que pour la finance, la direction, le proviseur adjoint et le chef d'établissement |
| Cases de visa de la fiche exportée | Une case par étape du circuit de la version en cours. Une case n'est cochée et « signée » que si la décision a été prise dans l'application : la signature est la mention du visa électronique (nom et date), pas une signature manuscrite. Les cases en attente restent vides et peuvent être signées à la main |
| Partie financière de la fiche exportée | Recettes et dépenses du service financier dès qu'il a saisi sa section ; sinon, déduites des besoins de l'organisateur, avec une mention qui le précise |
| En-tête des documents | Jusqu'à trois logos, réglés dans *Paramètres → Établissement* : celui de l'établissement à gauche, le second à droite (réseau, partenaire, homologation). Le troisième se place au centre quand les deux autres sont présents — le nom de l'établissement passe alors sous la ligne des logos — et à droite s'il n'y a pas de second logo. PNG ou JPEG pour les exports Word et PDF (une image WebP ne s'affiche qu'à l'écran) |
| Suppression d'une fiche | L'organisateur supprime lui-même un brouillon jamais déposé. Toute autre suppression est réservée à l'administrateur local, depuis *Paramètres → Suppression de fiches* (ou depuis le dossier s'il y a accès), avec un motif obligatoire. Elle est définitive et emporte tout le dossier ; l'intitulé, le statut, l'organisateur, l'auteur et le motif restent au journal de l'établissement, et l'organisateur est prévenu. La liste proposée à l'administrateur ne montre que l'intitulé, l'organisateur, le statut et la date : elle n'ouvre pas le contenu des dossiers. Pour une action qui n'aura pas lieu, « Annuler l'action » reste la voie normale |
| Arrivée après la connexion | Une personne autorisée dans un seul établissement utilisable arrive directement sur l'accueil. Avec plusieurs établissements, elle choisit toujours explicitement son espace ; sans aucun, elle voit « Mon accès ». Le menu garde un lien « Mon accès » (« Changer d'espace » s'il y a plusieurs espaces) |
| Périmètre des statistiques | Calculées sur les fiches que la personne peut ouvrir, déposées au moins une fois ; les brouillons ne comptent pas. Un enseignant voit donc ses propres chiffres, la cheffe d'établissement ceux de toute l'école. Le périmètre est rappelé à l'écran et dans le bilan annuel |
| « Validées » et coûts | « Validées » comprend les actions réalisées. Les coûts sont ceux du budget prévisionnel de l'organisateur ; les fiches refusées ou annulées n'y pèsent pas ; les dépenses réalisées saisies par la finance sont données à part |
| Délai de décision | Du premier dépôt au dernier visa ou au refus ; les allers-retours pour compléments sont inclus |
| Bilan annuel | Rédigé par l'application à partir des chiffres calculés, sans IA ; le document exporté est modifiable |
| Bilan d'une action | Renseigné par l'équipe du projet une fois la réalisation confirmée ; lisible par qui peut ouvrir le dossier ; aucune liste nominative |
| Médias | Visibles de la seule équipe du projet (la direction et l'administration n'y accèdent pas). 4 Mo par fichier, 40 par projet. Le service communication ne voit un média que s'il est autorisé **et** joint à une demande |
| Droits de diffusion | Déclarés par l'équipe, par canal (site, réseaux sociaux, lettre aux familles, affichage, presse), sur l'un de deux fondements : aucun élève reconnaissable, ou autorisations des familles vérifiées. L'application ne stocke pas ces autorisations |
| Demande de communication | Possible une fois la fiche validée ou réalisée ; modifiable par l'équipe tant qu'elle est « À préparer » ; rôle « Service communication » attribué par l'administrateur local |
| Archives | Dossiers réalisés, annulés ou refusés, et dossiers archivés. La recherche ne porte pas sur les notes internes |
| Archivage par année | Décidé par l'administrateur local, qui ne voit que des nombres ; ne touche que les dossiers clos ; réversible |
| Duplication | Réservée aux enseignants, pour un dossier qu'ils peuvent ouvrir ; les notes internes ne suivent que si la personne faisait partie de l'équipe d'origine |
| Import groupé de membres | Réservé à l'administrateur local. 300 personnes au plus par import ; un groupe plus grand est refusé (l'application n'importe ni population entière ni liste d'élèves). Mêmes rôles pour toutes les personnes cochées, ajustables ensuite une à une ; une personne déjà autorisée n'est jamais modifiée. La liste lue est une proposition temporaire, propre à l'établissement : supprimée à l'import, à l'abandon, et au plus tard une heure après |
| Groupe Microsoft 365 | Membres directs seulement (pas les sous-groupes) ; comptes invités d'une autre organisation écartés ; adresse retenue : l'identifiant de connexion. Le jeton Microsoft n'est ni enregistré ni journalisé ; l'annuaire lu doit être celui de l'organisation de l'établissement, par le compte de la personne connectée |
| E-mails | Désactivés par défaut dans chaque établissement ; chaque membre peut les refuser pour lui-même |
| Retards | Une seule notification par tâche en retard (une nouvelle si l'échéance est modifiée) ; contrôle quotidien |

## Mise en ligne et services payants

Rien n'est déployé. La cible retenue est **Vercel** (application) et **Neon**
(base PostgreSQL) ; le guide pas à pas est
[`docs/deploiement-vercel-neon.md`](docs/deploiement-vercel-neon.md).

Ce que le dépôt prévoit pour cette cible :

- `vercel.json` fixe la commande de construction (`npm run build:vercel`), la
  région (Francfort) et la tâche planifiée quotidienne.
- À chaque **mise en production**, les migrations sont appliquées avant la
  compilation. Un aperçu (branche, demande de fusion) ne touche jamais la base.
- La mise en production **s'arrête** si le compte de l'application est absent,
  identique au compte propriétaire ou trop puissant (super-utilisateur,
  `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, autre appartenance que `ps_app`).
- La connexion à une base hébergée est toujours chiffrée, certificat vérifié.
- `npm run db:seed` et `npm run db:reset` refusent une base distante.

Points d'attention :

- **Hébergement de l'application** (Vercel) : l'offre gratuite est réservée à un
  usage personnel et non commercial ; l'usage réel par un établissement peut
  relever de l'offre **payante**.
- **Base PostgreSQL hébergée** (Neon) : offre gratuite limitée en espace et en
  historique de restauration, puis **payante**. Les pièces et les médias sont
  enregistrés dans la base. L'application a besoin de deux comptes : un
  propriétaire pour les migrations, et un compte applicatif sans privilège qui
  endosse `ps_app`. `db/init/00_roles.sql` ne sert qu'au développement local.
- **API Gemini** (facultative) : offre **gratuite** avec quota journalier, sur
  laquelle Google indique pouvoir utiliser les contenus envoyés pour améliorer
  ses produits, et qui n'est pas proposée depuis toutes les régions ; au-delà,
  offre **payante** à l'usage. Voir [`docs/agent-ia.md`](docs/agent-ia.md).
- **API Claude** (facultative) : **facturée à l'usage**. Sans clé, l'application
  reste entièrement utilisable avec le gabarit « Généré sans IA ».
- **Envoi d'e-mails** (facultatif) : un service SMTP est en général **payant**
  au-delà d'un petit volume. Sans lui, les notifications restent dans
  l'application.
- **Tâche planifiée** (facultative) : sa fréquence et sa précision dépendent de
  l'offre Vercel ; un passage par jour suffit à l'application.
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

**Demandes de la réunion de relecture, non développées** — un rôle
« gestionnaire du calendrier » distinct de l'administrateur local (aujourd'hui,
les périodes et les événements se gèrent avec le rôle d'administrateur local,
que plusieurs personnes peuvent avoir) ; un agent IA qui apprend le style des
courriers de l'établissement ; les vidéos dans la médiathèque (JPEG et PNG
seulement) ; le dépôt d'un bilan ou de photos après l'archivage d'un dossier ;
une application installable sur téléphone (le site s'utilise dans le navigateur
du téléphone) ; un connecteur Copilot (voir [`docs/agent-ia.md`](docs/agent-ia.md)).

**Évolutions réservées par le cahier des charges** — recherche de photos par
description, sans identification des enfants (aujourd'hui, la médiathèque se
cherche par légende, nom de fichier et intitulé de projet) ; stockage objet
privé pour les pièces et les médias à la place de PostgreSQL ; graphiques dans
les statistiques (elles sont présentées en tableaux).

À étendre à chaque nouveau module : les tests d'isolation entre établissements.
Ils couvrent les pièces, les exports, les tâches, les données transmises à
l'IA, les médias, les demandes de communication, les statistiques et la
recherche dans les archives.
