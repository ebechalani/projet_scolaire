# Brancher un agent IA (facultatif)

L'application fonctionne entièrement **sans IA** : les documents, la liste de
contrôle et le programme des événements sont alors établis par les gabarits et
les règles de l'application (« Généré sans IA »). Brancher un fournisseur
améliore la rédaction et la finesse des propositions ; cela ne change ni les
droits, ni les circuits, ni ce qui est enregistré.

Deux connecteurs existent. Un seul est actif à la fois.

| Fournisseur | Réglage | Coût |
|---|---|---|
| **Gemini** (Google) | `AI_PROVIDER=gemini`, `GEMINI_API_KEY` | Offre gratuite avec quota journalier, puis offre payante à l'usage |
| **Claude** (Anthropic) | `AI_PROVIDER=claude`, `ANTHROPIC_API_KEY` | Facturé à l'usage |

> **État des vérifications.** Les deux connecteurs sont écrits et couverts par
> des tests automatisés contre un service **simulé en local** (forme des
> demandes, clé transmise dans un en-tête, lecture des réponses, messages
> d'erreur, repli sans IA). **Aucune rédaction réelle n'a été vérifiée** : aucune
> clé n'était disponible et les tests interdisent tout envoi externe. Le service
> réel de Gemini n'a été sollicité qu'une fois, à la main, avec une clé
> volontairement fausse et sans aucune donnée : l'adresse répond et le refus
> « clé non valide » est bien lu. Le premier essai réel se fait avec le bouton
> « Tester la connexion » décrit plus bas.

## 1. Ce que reçoit le fournisseur

- Uniquement les informations utiles au texte demandé : intitulé, type
  d'action, dates et horaires, lieu, classes, programme, besoins exprimés.
- Jamais de liste d'élèves, de photo, de pièce jointe, de remarque interne, de
  visa ni de détail du budget.
- Pour un document destiné aux familles : seulement ce que les familles liront.
- Pour le programme d'un événement : ce que tout membre lit déjà au calendrier
  (intitulé, créneau, classes, lieu), sans aucun nom de personne.
- L'essai de connexion ne transmet aucune donnée de l'établissement.

Chaque réponse est une **proposition** : rien n'est enregistré, attribué ni
diffusé sans l'accord d'une personne. Si le service ne répond pas, le gabarit
de l'application prend le relais.

## 2. Gemini : obtenir une clé

1. Ouvrez Google AI Studio (`aistudio.google.com`) avec un compte Google, de
   préférence un compte de l'établissement et non un compte personnel.
2. Menu **Get API key** → **Create API key**. Copiez la clé.
3. Sur Vercel : *Settings → Environment Variables*, environnement
   **Production**, ajoutez :

   | Nom | Valeur |
   |---|---|
   | `AI_PROVIDER` | `gemini` |
   | `GEMINI_API_KEY` | la clé copiée |

   Ne mettez pas la clé ailleurs : ni dans le dépôt, ni dans un message, ni dans
   l'application.
4. Relancez un déploiement (*Deployments → … → Redeploy*) : les variables ne
   sont lues qu'au démarrage.
5. Connectez-vous comme administrateur local, ouvrez *Paramètres → Agent IA*
   et cliquez sur **Tester la connexion**.

Ce que répond l'essai, et quoi faire :

| Message | Cause | Remède |
|---|---|---|
| « La clé GEMINI_API_KEY contient un caractère inattendu… » | Clé recopiée à la main, depuis un affichage masqué (« AIza…abcd ») ou avec un retour à la ligne | Dans Google AI Studio, utiliser le bouton de copie de la clé, la recoller dans Vercel, redéployer |
| « La clé GEMINI_API_KEY n'est pas valide. » | Clé incomplète, supprimée ou d'un autre service | Même remède |
| « Google refuse les appels venant de la région… » | Offre gratuite non proposée là où tourne le serveur | Offre payante, ou autre région dans `vercel.json` |
| « Le quota de l'offre Gemini est atteint… » | Trop de demandes sur la période | Attendre ; l'application rédige sans IA entre-temps |
| « Google ne répond pas depuis le serveur… la liaison… est en cause » | Aucune réponse de Google, avant même la vérification de la clé | Réessayer plus tard ; si cela dure, changer la région du serveur dans `vercel.json` |
| « Google est joignable et accepte la clé, mais le modèle… n'a pas répondu » | Le modèle par défaut ne répond pas à cette clé | Renseigner `AI_MODEL` avec l'un des modèles que le message propose, puis redéployer |
| « Le service Gemini est injoignable depuis le serveur… » | Panne réseau entre le serveur et Google | Réessayer plus tard |

L'essai se fait en deux temps : il interroge d'abord Google sans rien faire
rédiger (liaison et clé), puis demande un mot au modèle. Il ne transmet aucune
donnée de l'établissement.

`AI_MODEL` est facultatif. Sans lui, l'application utilise
`gemini-flash-latest`, un alias que Google fait pointer vers son modèle
« Flash » courant. Si Google retire ce nom, l'essai de connexion l'indique
(« Le modèle demandé n'existe pas… ») : renseignez alors `AI_MODEL` avec un nom
de la liste affichée dans Google AI Studio.

### À savoir avant d'utiliser l'offre gratuite

- **Usage des contenus.** Google indique que, sur l'offre gratuite de l'API
  Gemini, les contenus envoyés peuvent servir à améliorer ses produits ; ce
  n'est pas le cas sur l'offre payante. L'application n'envoie ni nom d'élève
  ni remarque interne, mais des intitulés, dates, lieux et classes partent bien
  chez Google. C'est à l'établissement d'en décider.
- **Quota.** L'offre gratuite limite le nombre de demandes par minute et par
  jour ; ces limites changent. Quand le quota est atteint, l'application
  bascule sur le gabarit sans IA et le signale.
- **Région.** L'offre gratuite n'est pas proposée depuis toutes les régions
  (notamment l'Espace économique européen, le Royaume-Uni et la Suisse). Or
  l'application s'exécute à Francfort (`fra1` dans `vercel.json`). Si l'essai de
  connexion répond « Google refuse les appels venant de la région où tourne le
  serveur », deux solutions : activer la facturation sur le projet Google
  (offre payante), ou déplacer l'exécution de l'application dans une région
  acceptée, en remplaçant `fra1` dans `vercel.json`. Ce second choix change le
  lieu de traitement des données : il se décide en connaissance de cause.

## 3. Claude

1. Créez une clé dans la console Anthropic.
2. Sur Vercel, environnement **Production** : `AI_PROVIDER=claude` et
   `ANTHROPIC_API_KEY`.
3. Redéployez, puis *Paramètres → Agent IA → Tester la connexion*.

## 4. Copilot de Microsoft 365

Le Copilot Chat fourni avec Microsoft 365 est une interface de discussion pour
les personnes ; il ne s'appelle pas depuis une autre application. L'interface de
programmation de Microsoft 365 Copilot demande la licence payante « Microsoft 365
Copilot » pour chaque utilisateur. Ce n'est donc pas une solution gratuite pour
cette application, et aucun connecteur Copilot n'est développé.

## 5. Revenir en arrière

Remettez `AI_PROVIDER=aucun` (ou supprimez la variable) et redéployez : plus
aucun appel ne part, et rien n'est perdu.
