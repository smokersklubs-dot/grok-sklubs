# SKLUBOT — état du moteur cognitif et priorités de qualification

**État établi le 8 décembre 2026 par lecture du code.**
**Mise à jour datée du 16 décembre 2026 (main `e725fc7a`) : voir la [section 7](#7-mise-à-jour-du-16-décembre-2026).**
Base auditée : [`63575ce07f8e13acdcb8da230af94e961471172c`](https://github.com/smokersklubs-dot/grok-sklubs/commit/63575ce07f8e13acdcb8da230af94e961471172c).
Cette passation décrit le comportement de l'assistant, sa méthode, sa mémoire et sa supervision.
Elle ne constitue ni une nouvelle exécution de modèle ni une comparaison avec Grok Bot.

## 1. Comment lire cet état

- **Code présent** : mécanisme trouvé dans la base auditée ; sa présence ne prouve pas sa qualité cognitive.
- **Test identifié** : fichier existant et pertinent, avec réponses simulées ou contrôles déterministes quand indiqué.
- **Hors ligne** : couverture technique identifiée dans les tests ; le [contrôle déterministe de la passation](runs/2026-12-08/cognitive-handoff/README.md) consigne séparément la mesure relancée, 362/368.
- **Réel à qualifier** : comportement à observer avec un modèle connecté et des preuves de mission.
- **Limite** : portée exacte du mécanisme, défaut confirmé par lecture ou critère encore à mesurer.

La [CI de la source auditée](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47946176299) a réussi.
Ses résultats historiques restent associés à ce commit ; ils ne valident pas des modifications futures.
Le [bilan I03 et les preuves archivées](https://github.com/smokersklubs-dot/grok-sklubs/blob/775e498cc35ffe2cf166f9f0dad432cc22157f99/docs/intelligence/I03-REPORT-RECEPTION.md) distinguent tests, transports et exécution réelle.
Le [rapport natif original](https://github.com/smokersklubs-dot/grok-sklubs/blob/775e498cc35ffe2cf166f9f0dad432cc22157f99/docs/intelligence/runs/2026-12-07/i03/codex-file-first.json) conserve la tentative échouée.
Sa [vérification hors ligne](https://github.com/smokersklubs-dot/grok-sklubs/blob/775e498cc35ffe2cf166f9f0dad432cc22157f99/docs/intelligence/runs/2026-12-08/report-reception/i03-native-report-verification.json) et le [manifeste des preuves](https://github.com/smokersklubs-dot/grok-sklubs/blob/775e498cc35ffe2cf166f9f0dad432cc22157f99/docs/intelligence/runs/2026-12-08/report-reception/manifest.json) restent attachés à leur source historique.
La tentative réelle documentée s'est arrêtée sur `permission_denied`, avant réponse réussie du modèle.
Aucune première mission cognitive réussie avec le véritable Claude du PC n'est établie par cette passation.
Ne pas additionner des suites qui se recouvrent pour annoncer un nombre de missions indépendantes.

Les consignes de reprise sont dans [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md).
Le comportement cible est défini dans [BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md).

## 2. Matrice des douze dimensions

Les tests cités ci-dessous existent dans la base auditée. « Présent » ne signifie pas « validé avec un modèle réel ».
La colonne hors ligne décrit leur nature. Les suites citées n'ont pas toutes été relancées pour cette documentation ;
la nouvelle mesure déterministe et la CI historique restent identifiées séparément.

| Dimension | Code présent | Tests identifiés | Hors ligne | Réel | Limite principale |
|---|---|---|---|---|---|
| Compréhension de l'intention | [conversationrules](../../server/src/agent/conversationrules.ts), [steering](../../server/src/agent/steering.ts) | [bot-behaviour](../../server/test/bot-behaviour.test.ts), [wave6-loop](../../server/test/wave6-loop.test.ts) | Consignes et messages simulés | À qualifier | Une règle peut être présente dans le prompt sans être suivie ; ambiguïtés de `METHOD_BLOCK`. |
| Planification et objectifs | [planmode](../../server/src/agent/planmode.ts), [goals](../../server/src/agent/goals.ts), [goalcriteria](../../server/src/agent/goalcriteria.ts) | [loop-plus](../../server/test/loop-plus.test.ts), [wave6-loop](../../server/test/wave6-loop.test.ts) | Plans, critères et états simulés | À qualifier | La relecture récupère le dernier message utilisateur ; critères facultatifs. |
| Raisonnement observable | [prompt](../../server/src/agent/prompt.ts), [secondopinion](../../server/src/agent/secondopinion.ts) | [model-extras](../../server/test/model-extras.test.ts) | Deuxième avis simulé | À qualifier | Un avis ou un plan n'est pas une preuve de raisonnement correct. |
| Exécution des actions | [loop](../../server/src/agent/loop.ts), [executions](../../server/src/agent/executions.ts) | [evaluation-engine](../../server/test/evaluation-engine.test.ts), [core-reliability](../../server/test/core-reliability.test.ts) | Boucle et actions contrôlées | À qualifier | Valider le résultat concret, pas seulement la sortie d'un outil. |
| Correction et récupération | [reliability](../../server/src/agent/reliability.ts), [failures](../../server/src/agent/failures.ts) | [core-reliability](../../server/test/core-reliability.test.ts), [loop-plus](../../server/test/loop-plus.test.ts) | Erreurs et reprises simulées | À qualifier | Réessayer n'établit pas que l'agent a changé de méthode utilement. |
| Autonomie et progrès | [autocontinue](../../server/src/agent/autocontinue.ts), [watch](../../server/src/agent/watch.ts) | [turn-control](../../server/test/turn-control.test.ts), [watch](../../server/test/watch.test.ts) | Budgets, blocages et compteurs | À qualifier | Appels différents ≠ rapprochement démontré du résultat attendu. |
| Mémoire et apprentissage pratique | [memory](../../server/src/agent/memory.ts), [workrecall](../../server/src/agent/workrecall.ts) | [memory-l67-l80-l132](../../server/test/memory-l67-l80-l132.test.ts), [memory-research-build](../../server/test/memory-research-build.test.ts) | Résumés et rappel contrôlés | À qualifier | Structure d'un résumé et pertinence lexicale ne garantissent pas sa fidélité. |
| Persistance et reprise | [restartguard](../../server/src/agent/restartguard.ts), [session-rebuild](../../server/src/agent/session-rebuild.ts) | [core-engine](../../server/test/core-engine.test.ts), [turn-control](../../server/test/turn-control.test.ts) | Sessions et interruptions simulées | À qualifier | Contexte reconstruit borné ; vérifier chaque action dont l'effet reste incertain. |
| Collaboration et supervision | [team](../../server/src/agent/team.ts), [bgtasks](../../server/src/agent/bgtasks.ts), [secondopinion](../../server/src/agent/secondopinion.ts) | [loop-plus](../../server/test/loop-plus.test.ts), [model-extras](../../server/test/model-extras.test.ts) | Délégation et avis simulés | À qualifier | Désaccords et preuves des agents ne sont pas automatiquement arbitrés. |
| Vérification des résultats | [endcheck](../../server/src/agent/endcheck.ts), [receipt](../../server/src/agent/receipt.ts), [claims](../../server/src/agent/claims.ts) | [loop-plus](../../server/test/loop-plus.test.ts), [dsbot-claims](../../server/test/dsbot-claims.test.ts) | Contrôles de fin et reçus | À qualifier | Couverture partielle ; une absence d'alerte n'est pas une preuve positive. |
| Permissions et limites d'arrêt | [authorize](../../server/src/agent/authorize.ts), [grounding](../../server/src/agent/grounding.ts), [turnbudget](../../server/src/agent/turnbudget.ts) | [security-review](../../server/test/security-review.test.ts), [review-breaker](../../server/test/review-breaker.test.ts), [watch](../../server/test/watch.test.ts) | Décisions et arrêts contrôlés | À qualifier | Vérifier les effets réels d'un arrêt et la conservation des autorisations valides. |
| Attitude et communication | [prompt](../../server/src/agent/prompt.ts), [promises](../../server/src/agent/promises.ts), [claims](../../server/src/agent/claims.ts) | [bot-behaviour](../../server/test/bot-behaviour.test.ts), [dsbot-claims](../../server/test/dsbot-claims.test.ts) | Textes et annonces simulés | À qualifier | Ton, pertinence des questions et honnêteté doivent être observés en interaction. |

## 3. Ce que Claude doit préserver

La boucle existante sait demander une action, traiter son résultat et poursuivre.
Les objectifs, cartes de plan, files de travail, reprises, budgets et accords font partie du produit.
Les compléments doivent s'y rattacher et garder la continuité entre conversation, mission et livrable.

Le `judge` de [loop.ts](../../server/src/agent/loop.ts) et le relecteur d'[authorize.ts](../../server/src/agent/authorize.ts) examinent surtout l'autorisation d'une action.
Ils ne certifient pas que cette action a produit un résultat correct.
Le contrôle de qualité relève notamment d'[endcheck.ts](../../server/src/agent/endcheck.ts), des critères et des preuves de mission.

La mémoire durable, les résumés et les leçons modifient le contexte disponible pour les demandes suivantes.
Ils ne réentraînent pas automatiquement les poids du modèle.
Un deuxième modèle peut aider à vérifier ; son accord ne remplace pas l'examen du résultat.

## 4. Neuf lacunes et priorités pour Claude

### C01 — P0 : rendre les consignes de méthode cohérentes

**Constat.** [conversationrules.ts](../../server/src/agent/conversationrules.ts) définit `METHOD_BLOCK`, injecté par [prompt.ts](../../server/src/agent/prompt.ts).
Deux règles demandent « répondre oui/non puis proposer » à « Can you…? » et « une seule reprise » après échec temporaire.
Ces formulations peuvent contredire une demande d'action déjà claire et les budgets configurés de [reliability.ts](../../server/src/agent/reliability.ts).
[bot-behaviour.test.ts](../../server/test/bot-behaviour.test.ts) exige actuellement la présence de ces formulations.

**Travail.** Aligner l'interprétation de l'intention, les reprises et les limites sur le contrat de comportement.
Respecter la différence entre une question de capacité et une demande de travail formulée comme une question.
Ne pas remplacer un test de chaîne de caractères par une autre chaîne puis déclarer le comportement validé.

**Critère.** Une demande claire « peux-tu corriger ce fichier ? » déclenche le travail autorisé ; une question de capacité seule reçoit une réponse adaptée.
Un incident temporaire suit la politique de reprise effective, avec arrêt et explication lorsque son budget est épuisé.

### C02 — P0 : conserver une demande complète sur plusieurs échanges

**Constat.** [planmode.ts](../../server/src/agent/planmode.ts), `planAndRequest`, retrouve le dernier message utilisateur avant une carte de plan.
Cette comparaison ne reconstruit pas à elle seule les exigences accumulées au cours de plusieurs messages.
Les ajouts en cours de travail disposent déjà de [steering.ts](../../server/src/agent/steering.ts).

**Travail.** Relier objectif, contraintes, livrables et critères au travail suivi, avec les corrections successives.
Une question de statut ne remplace pas l'objectif ; une annulation ou un changement explicite doit le modifier.

**Critère.** Après une demande en trois parties, une contrainte ajoutée, une question puis « continue », les exigences encore valides restent couvertes.
Les faits déjà accessibles ne sont pas redemandés sans raison précise.

### C03 — P0 : vérifier la fin à partir de la mission et de ses preuves

**Constat.** [endcheck.ts](../../server/src/agent/endcheck.ts), `wantsEndCheck`, cible certains travaux autonomes et filtre sur un rapport apparemment partiel ou des URL.
Une réponse assurée dans le chat ordinaire peut donc ne pas être contrôlée par ce mécanisme.
[goalcriteria.ts](../../server/src/agent/goalcriteria.ts), `recordEvidence`, contrôle des chaînes non vides ; les critères restent facultatifs.

**Travail.** Déclencher le contrôle selon les livrables attendus et les critères, sans ajouter un appel coûteux à chaque réponse triviale.
Relier les preuves à des observations : contenu de fichier, résultat de test, élément visible ou reçu d'action identifiable.
Conserver le traitement prudent déjà ajouté dans la PR nº 54 lorsqu'une vérification de fin échoue.

**Critère.** Trois fichiers annoncés, dont un absent et un incorrect, ne donnent pas une mission réussie.
Un contrôle indisponible laisse la réussite non vérifiée ; une réponse HTTP réussie seule ne valide pas une livraison.

### C04 — P0 : distinguer confirmé, contredit et non vérifiable

**Constat.** [receipt.ts](../../server/src/agent/receipt.ts), `existsOnComputer`, évite une alerte de fichier absent lorsque le contrôle est inconnu.
[claims.ts](../../server/src/agent/claims.ts) et le reçu ignorent aussi certaines erreurs de vérification.
Le reçu rapproche des catégories d'actions et de paroles, pas toujours l'identité et le contenu du livrable.

**Travail.** Porter un état de preuve explicite jusqu'au compte rendu final.
Ne pas confondre « aucun défaut détecté », « fichier présent » et « résultat demandé vérifié ».

**Critère.** Un contrôle de fichier qui échoue indique « non vérifiable » ; une sauvegarde d'un autre fichier ne valide pas celui annoncé.
Le rapport nomme le contrôle effectué et sa limite sans inventer une réussite.

### C05 — P1 : mesurer un progrès utile et changer de méthode

**Constat.** [autocontinue.ts](../../server/src/agent/autocontinue.ts), `takeAuto`, utilise des appels distincts et leur ensemble comme indice de progrès.
[reliability.ts](../../server/src/agent/reliability.ts) détecte plusieurs formes de répétition et d'échec.
Deux actions différentes ne démontrent toutefois pas une amélioration du résultat.

**Travail.** Compléter ces garde-fous par l'évolution des critères et des observations pertinentes.
Garder les limites de rounds, de temps, de coût et les arrêts existants.

**Critère.** Une alternance d'actions sans résultat nouveau conduit à une autre méthode justifiée ou à un blocage expliqué.
Une reprise utile poursuit ce qui reste et ne recommence pas le travail déjà vérifié.

### C06 — P1 : qualifier la fidélité de la mémoire

**Constat.** [memory.ts](../../server/src/agent/memory.ts), `summaryProblems`, vérifie structure, taille et certains secrets, pas chaque fait du résumé.
[workrecall.ts](../../server/src/agent/workrecall.ts) récupère des leçons pertinentes ; [memorykeep.ts](../../server/src/agent/memorykeep.ts) conserve les marques d'oubli.
Ces mécanismes doivent être confrontés à des changements de préférence et à des contradictions.

**Travail.** Qualifier conservation des contraintes, provenance, dernière correction valide, faits contestés et oubli demandé.
Préserver la priorité de la conversation actuelle sur les souvenirs.

**Critère.** Une préférence corrigée reste corrigée après résumé et nouvelle conversation.
Une information volontairement oubliée ne réapparaît pas depuis un résumé ou une leçon.
Les données propres à SKLUBS restent exclues de la collecte par le Deep Scanner et de la mémoire collective ; un espace privé exige une autorisation distincte.

### C07 — P1 : reprendre sans dupliquer et respecter les interruptions

**Constat.** [restartguard.ts](../../server/src/agent/restartguard.ts) bloque le rejeu aveugle d'actions incertaines.
[session-rebuild.ts](../../server/src/agent/session-rebuild.ts) reconstruit une session avec au plus 30 messages et 12 000 caractères.
Ces garanties techniques ne prouvent pas que le modèle vérifiera correctement l'état après reprise.

**Travail.** Tester arrêt, correction, question de statut, perte de session et résultat reçu tardivement dans le parcours réel.
Rendre visibles les informations qui manquent et conserver les actions déjà observées.

**Critère.** Après une interruption entre l'effet d'une action et son reçu, la reprise vérifie l'état avant toute répétition.
« Arrête » interrompt le travail ; une question de statut reçoit une réponse puis laisse poursuivre la mission autorisée.

### C08 — P1 : superviser les agents à partir des résultats

**Constat.** [team.ts](../../server/src/agent/team.ts) gère attentes, retours tardifs et limites entre agents.
[secondopinion.ts](../../server/src/agent/secondopinion.ts) fournit aussi au deuxième modèle la première réponse ; il ne lui ouvre pas automatiquement les artefacts.
L'accord verbal de deux agents ne démontre ni indépendance ni exactitude.

**Travail.** Associer aux sous-missions un résultat attendu et leurs preuves, puis faire examiner les contradictions par le superviseur.
Pour une vérification qui le justifie, donner d'abord les critères et les éléments observables au relecteur.

**Critère.** Deux agents en désaccord produisent un arbitrage qui cite les éléments contrôlés et les incertitudes restantes.
Un agent en retard ou en échec ne fait pas déclarer la mission globale terminée.

### C09 — P1 : qualifier l'attitude et la communication de travail

**Constat.** [prompt.ts](../../server/src/agent/prompt.ts) demande un ton direct, des nouvelles utiles et un résultat vérifié.
[claims.ts](../../server/src/agent/claims.ts) repère certaines annonces de travail sans activité ; ces règles ne couvrent pas toute conversation naturelle.
Le contrôle d'une formulation de prompt ne mesure pas l'utilité d'une question ou d'une réponse.

**Travail.** Tester les échanges courts, les corrections, l'ambiguïté réelle, les échecs et les limites de compétence.
L'assistant doit agir sur les demandes autorisées, signaler ses incertitudes et demander seulement ce qui manque réellement.
Le raisonnement observable comprend plan, hypothèses utiles, choix justifiés et contrôles ; il ne requiert pas une transcription de pensée interne.

**Critère.** Aucun travail de fond annoncé sans tâche lancée ; aucun résultat ou lien inventé ; aucune relance inutile de permission déjà accordée.
Le compte rendu dit ce qui est terminé, ce qui reste et qui agit ensuite, avec les limites réellement rencontrées.

## 5. Ordre de réalisation et réception

1. Relever les instructions actuelles et conserver cette base comme point de comparaison documentaire.
2. Traiter C01 et C02 ; documenter les règles d'intention et la représentation du travail suivi.
3. Traiter C03 et C04 ; rendre les verdicts de fin et leur provenance observables.
4. Qualifier C05 à C09 sur des missions bornées et des données de test.
5. Pour chaque changement, ajouter seulement les tests qui vérifient un comportement ou une régression réelle.
6. Exécuter les contrôles requis du commit livré, puis les missions avec modèle connecté quand l'environnement le permet.
7. Conserver les échecs, les artefacts originaux, le modèle, le commit, les limites, la durée et les consommations connues.

Chaque mission reçoit des critères avant l'exécution et un verdict distinct : réussite, échec, blocage ou non vérifiable.
Une réponse simulée valide le harnais ; elle ne qualifie pas le modèle.
Un résultat issu d'un autre modèle ou d'une reprise doit l'indiquer.
Les coûts ou tokens absents restent inconnus.

Pour chaque critère, le rapport de réception doit permettre de retrouver :

- la demande et les corrections applicables, avec leur ordre ;
- les actions demandées, leurs reçus et les observations indépendantes du résultat ;
- le verdict, ses preuves et les contrôles qui n'ont pas pu être effectués ;
- les interventions humaines, reprises, changements de modèle et limites atteintes.

L'évaluateur ne doit pas obtenir « réussite » en modifiant le critère après avoir vu le résultat.

## 6. État de cette livraison documentaire

Ce document ne change aucun comportement d'exécution et ne ferme aucune lacune par sa seule rédaction.
Il ne revendique aucune nouvelle mission réelle, comparaison de modèles ou équivalence à Grok Bot.
Les mécanismes existants doivent être conservés et les améliorations livrées sur des changements examinables.
Le prochain résultat attendu est une qualification comportementale traçable, reliée au code qui l'a produite.

## 7. Mise à jour du 16 décembre 2026

Les sections 1 à 6 restent l'état établi le 8 décembre sur `63575ce0`. Cette section ajoute l'état de `main`
au commit [`e725fc7a`](https://github.com/smokersklubs-dot/grok-sklubs/commit/e725fc7a281460e32a9c04e74f69393aeaded65b),
sans modifier le code ni relancer de campagne.
Référence de sortie : [audit du 16/12](../release/AUDIT-SORTIE-2026-12-16.md).

**Ce qui a changé.** La [PR #217](https://github.com/smokersklubs-dot/grok-sklubs/pull/217)
« Cognitive Final Release — P0 behavior, evidence and autonomous completion hardening » a été fusionnée le 15/12
(commit de fusion [`3f1682e5`](https://github.com/smokersklubs-dot/grok-sklubs/commit/3f1682e59898b631145171ca55f27b8628727232),
vérifié par `gh pr view 217 --json state,mergeCommit`). Elle modifie 37 fichiers, dont `conversationrules.ts`, `prompt.ts`,
`goals.ts`, `goalcriteria.ts`, `endcheck.ts`, `claims.ts`, `receipt.ts`, `autocontinue.ts`, `mission-supervisor.ts`,
et ajoute des tests dans les suites existantes (`bot-behaviour`, `dsbot-claims`, `loop-plus`, `wave6-loop`,
`turn-control`, `mission-supervisor`, `research-cognitive-evidence`).

**Preuve d'exécution sur `e725fc7a`.** [CI `ci` réussie](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49865139666) :
`npm run test:intelligence` 112/112 ; job `server` 3 741 tests, 3 737 réussis, 0 échec, 4 ignorés
(Godot et runtimes 3D absents, aucun test cognitif ignoré). Ces tests utilisent des réponses de modèle scriptées
et des contrôles déterministes.

| Lacune | État au 16/12 | Preuve | Ce qui manque |
|---|---|---|---|
| C01 — consignes de méthode | PASS_LOCAL | #217 (`conversationrules.ts`, `prompt.ts`), `bot-behaviour.test.ts` vert dans la CI ci-dessus | Observation avec un modèle réel |
| C02 — demande complète sur plusieurs échanges | PASS_LOCAL | #217 (`goals.ts`, `planmode.ts`, `loop.ts`), `wave6-loop` et `loop-plus` verts | Missions réelles multi-échanges |
| C03 — fin vérifiée par la mission et ses preuves | PASS_LOCAL | #217 (`endcheck.ts`, `goalcriteria.ts`, `receipt.ts`), `loop-plus` et `turn-control` verts | Vérification sémantique des livrables, modèle réel |
| C04 — confirmé, contredit, non vérifiable | PASS_LOCAL | #217 (`claims.ts`, `researchevidence.ts`), `dsbot-claims` et `research-cognitive-evidence` verts | Recherche réelle multi-sources |
| C05 à C09 | Partiel | #217 touche `autocontinue.ts` (C05) et `mission-supervisor.ts` (C08) ; C06, C07 et C09 n'ont pas de nouvelle preuve dans cette mise à jour | Qualification complète hors ligne puis réelle |
| Validation avec un modèle réel | REMAINING | Aucun rapport de campagne réelle sur `e725fc7a` | Budget et environnement autorisés ([audit](../release/AUDIT-SORTIE-2026-12-16.md), section A6) |
| Comparaison avec Grok Bot | REMAINING | Aucune | Comparatif reproductible dans les mêmes conditions |

PASS_LOCAL ne veut dire ni « validé avec un modèle réel » ni « comparé à Grok Bot ». Une réponse scriptée valide
le harnais, pas le modèle (section 5). Le résultat de la CI reste attaché à `e725fc7a` et ne valide pas un commit ultérieur.

## 8. Plan apprentissage, direction et travail — 20 décembre 2026

Demande du propriétaire : « Fait les 10 chantiers ». Branche `claude/apprentissage-10`, construite sur la PR #359.
Niveau atteint : **codé et testé hors ligne** (`server/test/apprentissage-10.test.ts`, données fictives).
Rien n'est encore **validé avec un modèle réel** ni **comparé à Grok Bot**.

| # | Chantier | Ce qui est codé | Où |
|---|---|---|---|
| 1 | Mesure avant/après | `--save`, `--history`, `--compare` ; chaque mesure garde sa date et son commit | `server/eval/history.ts`, `run.ts` |
| 2 | Leçon après résultat vérifié | une mission terminée (avec preuve) ou ratée laisse une leçon liée à ses preuves ; champ `lesson` de `mission_update` | `agent/worklessons.ts`, `agent/missiontools.ts` |
| 3 | Validation des leçons | statut proposée / validée / refusée ; une leçon refusée n'est plus jamais montrée au bot ; une leçon non validée est présentée comme un fait passé, pas une méthode | `PATCH /work-lessons/:id`, `agent/workrecall.ts` |
| 4 | Petite bibliothèque de méthodes | 20 méthodes propres au plus par bot (archivées à part) ; au-delà, améliorer ou retirer | `skillhealth.ts` `MAX_BOT_SKILLS`, `agent/skilltools.ts` |
| 5 | Révision sur échec | après 2 échecs depuis la dernière version, `skill_read` montre les échecs réels et demande la réécriture ; l'ancienne version reste restaurable | `skillhealth.ts` `revisionNote` |
| 6 | Instructions du propriétaire | `self_update` demande l'accord avant de retirer une ligne des instructions | `agent/tools-team.ts` `removedLines` |
| 7 | Restaurer une version | liste et restauration des versions des réglages ; la restauration est elle-même gardée | `GET /bots/:id/revisions`, `POST …/restore` |
| 8 | Routines | une exécution planifiée après un échec reçoit la cause de cet échec | `scheduler.ts` `lastFailureLesson` |
| 9 | Onglet « Intelligence et évolution » | leçons (valider / refuser), méthodes (« à revoir »), versions (restaurer) | `evolution.ts`, `web/src/components/BotEvolution.tsx` |
| 10 | Validation réelle et Grok Bot | `--live --repeat 3` (stabilité) et `--import-grok … --against …` (rapport côte à côte) | `server/eval/history.ts` |

Limites : la révision d'une méthode est demandée au bot, pas imposée par une mesure automatique ; le banc
« avec / sans » existant (`/skills/:id/bench`) reste l'outil de comparaison d'une méthode. Le chantier 10 demande un
déploiement en préproduction de cette branche et une clé de bot d'évaluation : la campagne réelle n'a pas été lancée.

## 9. Promesses prouvées (20/12/2026)

Idée reprise de Rattle (anthropics/rattle : une fonction déclare ce qu'elle garantit et le compilateur refuse tant que la
preuve manque). Idée seulement : aucun code, aucune dépendance reprise.

| Élément | Où | État |
|---|---|---|
| Promesses d'une mission (10 au plus, sans doublon), écrites par le propriétaire ou le bot | `server/src/missionpromises.ts`, `POST /missions` (`promises`), `POST/DELETE /missions/:id/promises` | codé, testé hors ligne |
| Le bot rattache une preuve à chaque promesse (`mission_update` `keep`) ; une preuve qui n'existe pas est refusée | `server/src/agent/missiontools.ts` | codé, testé hors ligne |
| « done » refusé tant qu'une promesse n'a pas de preuve qui tient **au moment de la clôture** (une preuve supprimée ne compte plus) | `missiontools.ts`, `missionproof.ts` | codé, testé hors ligne |
| Les promesses sont dans la consigne de lancement du bot | `server/src/missionbrief.ts` | codé, testé hors ligne |
| Section « Promesses » de la page Mission (tenue / à prouver, ajout, retrait si non tenue) | `web/src/components/MissionPromises.tsx` | codé, vu en capture avec données fictives |

Limites : le contrôle prouve l'existence et la provenance d'une preuve (fichier, page, création, exécution), pas que son
contenu tient la promesse ; c'est au propriétaire d'en juger. Le propriétaire, lui, peut toujours clore une mission.
Pas validé avec un modèle réel, pas comparé à Grok Bot. Tests : `server/test/promesses-prouvees.test.ts` (4).
