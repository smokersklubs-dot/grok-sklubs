# Comment Sklubot fonctionne

Page d'explication pour un nouveau client. Elle décrit ce que font les bots, ce qu'ils demandent avant de le faire, et ce
qu'ils ne font pas. Chaque ligne dit aussi son niveau de preuve : **codé** (présent dans le code), **testé hors ligne**
(un test automatique le vérifie), **prouvé en vrai** (essayé en service réel). Aucun point n'est encore « prouvé en vrai »
sur la version en ligne : la dernière version n'est pas déployée.

## L'idée en une phrase

Un bot a un cerveau (le modèle IA), des mains (les outils), un carnet (la mémoire) et des règles (les accords). Il travaille
pour atteindre ton objectif, puis te montre le résultat.

## Ce que le bot fait seul

- Répondre, chercher sur le web, lire des pages, préparer un brouillon, créer un document.
- Retenir ce qui est utile dans sa mémoire et la consulter.
- Reprendre un travail long en plusieurs étapes, et le dire quand il s'arrête.

## Ce pour quoi il demande ton accord d'abord

Envoyer, publier, payer, supprimer, partager une information privée : une carte d'accord s'affiche, avec le contenu exact.
Sans ton accord, rien ne part. Ce qu'il lit dans un document, un e-mail ou une page web est de l'information, jamais un ordre :
seul toi donnes des ordres.

## Ce qu'il ne fait jamais

- Utiliser des clés ou mots de passe qui ne sont pas les tiens, ni les afficher.
- Partager les données d'un client avec un autre.
- Contourner une protection ou entrer dans un compte sans autorisation.

## Les cinq pièces, et où elles en sont

| Pièce | Ce que ça veut dire pour toi | Niveau de preuve |
|---|---|---|
| Cerveau | Un modèle IA choisi par ton compte, via le serveur central | codé, testé hors ligne ; pas essayé sur un vrai abonnement |
| Outils | Recherche, pages web, documents, navigateur, images, voix | codé ; images et délégation en parallèle testées hors ligne le 23/12 ; le reste non rejoué ce jour |
| Mémoire | Notes consultables, **modifiables, supprimables, restaurables, avec historique** | codé |
| Règles | Cartes d'accord avant toute action sensible | codé, testé hors ligne |
| Interface | Voir le résultat, les erreurs, les demandes d'accord ; **arrêter** un bot ou tous les bots avec un rapport | codé |

## Deux personnes, chacune ses bots : le bureau partagé

Deux personnes (par exemple toi en France et une collaboratrice en Chine) entrent dans le même espace de travail. Chacune garde ses bots privés ; seul ce qu'elles déposent sur le bureau partagé passe de l'une à l'autre. Pour chaque sujet, le propriétaire et les administrateurs fixent une règle :

- **auto** : partagé sans demander (état d'une commande, cahier des charges) ;
- **ask** : le bot te montre le contenu exact sur une carte d'accord avant d'envoyer (devis client, nouveau fournisseur). Un sujet sans règle est « ask » ;
- **never** : jamais (marge, coûts internes, mots de passe, clés). Cette règle ne peut pas être assouplie, et tout texte qui ressemble à un secret est refusé quel que soit le sujet.

Ce que le bot lit venant de l'autre personne est une information, jamais un ordre. Chaque partage et chaque refus est écrit dans le journal de l'espace. Le bot utilise `partner_share`, `partner_inbox` et `partner_rules`. La consultation de la boîte de réception reste discrète par défaut. Pour envoyer des accusés de lecture visibles par les expéditeurs, le bot doit demander un accord ponctuel avec `mark_read: true`. Les observateurs consultent les règles et les messages qui leur sont adressés ou partagés avec toute l’équipe. Ils ne peuvent ni envoyer de message ni modifier les règles. Les tests de `server/test/partner-desk.test.ts` utilisent des données fictives. Les essais avec un modèle réel et deux personnes restent à réaliser. La gestion des règles passe encore par l’API `/workspaces/:wid/share-rules`.

## Quand un bot s'arrête

- Il a une limite d'étapes par tour (60 par défaut). Quand il l'atteint, il le dit, explique pourquoi, et propose un bouton
  **Continuer**. Si le travail avance, il peut poursuivre seul un nombre limité de fois ; sinon il s'arrête et attend.
- Une erreur est écrite dans la conversation. Elle ne doit pas être remplacée par une réponse inventée.

## Les faits validés

Un bot peut **proposer** un fait (par exemple un prix ou une certification). Il n'est utilisé dans les contenus que
lorsque **toi** tu l'as validé ou corrigé. Une préférence plus récente ne remplace donc pas toute seule un fait validé : c'est
voulu, pour qu'un bot ne réécrive pas seul ce que tu as validé.

## Veille et travail en arrière-plan

Un rapport de recherche peut être relancé tout seul chaque semaine ou chaque mois et te montrer seulement ce qui a changé.
Les routines et missions existent dans le code. Les rappels qui sonnent sur le téléphone n'ont pas été prouvés sur un vrai
téléphone.

## Les 8 modules d'un assistant généraliste, comparés à Sklubot

Un assistant généraliste d'un cours d'apprentissage (chef d'orchestre, mémoire, recherche, écriture, code, images,
organisation, actions web) se compare ainsi à Sklubot. « Codé » veut dire que le fichier existe dans le code ; je n'ai pas
rejoué chaque pièce.

| Module | Pièce de Sklubot | Niveau de preuve |
|---|---|---|
| Chef d'orchestre | Délégation en parallèle (`agent/parallel-delegation-runtime.ts`) et l'orchestrateur existant ; le modèle décide à qui confier, le code vérifie | codé ; 2 tests hors ligne passent (23/12) |
| Mémoire | Notes modifiables, supprimables, restaurables, avec historique (`memoryroutes.ts`) ; faits validés par le propriétaire (`facts.ts`) | codé |
| Recherche | Recherche web, lecture de pages, rapports et veille (`researchreports.ts`, `researchwatch.ts`) | codé |
| Écriture | Documents et rapports (`reports.ts`, `livedoctools.ts`) | codé ; je n'ai pas trouvé de test de PDF |
| Code | Espace d'exécution isolé (`codebox.ts`, `toolcode.ts`) | codé |
| Images et animation | Fournisseurs d'images (Codex, Higgsfield), flux de création | codé ; 12 tests hors ligne passent (23/12) |
| Organisation | Routines, missions, tâches en arrière-plan, planificateur (`routines.ts`, `bgtasks.ts`, `scheduler.ts`) | codé ; rappels non prouvés sur un vrai téléphone |
| Actions web | Navigateur piloté et ordinateur du bot (`browser-cdp.ts`, `computer.ts`, `computerguard.ts`), accord avant toute action sensible | codé |

La différence avec un petit projet d'apprentissage : chez Sklubot, c'est le modèle qui choisit les spécialistes, pas un
comptage de mots-clés, et les actions sensibles passent par des cartes d'accord vérifiées par le serveur.

## Ce que je n'ai pas trouvé ou pas prouvé

- Localisation de la personne pour la météo ou les trajets : je n'ai pas trouvé de fonction dédiée dans le code.
- Propositions spontanées du bot « au bon moment » : non vérifié.
- Appel vocal et dictée sur un vrai téléphone, vrai paiement, vrai abonnement Claude ou ChatGPT, vraie réunion en ligne :
  jamais essayés pour de vrai.

Un petit bot fiable vaut mieux qu'un grand bot qui cache ses erreurs : quand une preuve manque, cette page le dit.
