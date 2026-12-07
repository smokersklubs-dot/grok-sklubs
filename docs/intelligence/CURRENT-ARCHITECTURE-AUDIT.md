# Audit du moteur cognitif actuel (I01)

Date : 07/12/2026. Code lu : `main` au commit `5fced6f` (après les PR 44 à 51). Méthode : lecture du code (pas de la
documentation), puis mesure des fonctions déterministes avec le harnais `server/eval` (voir [BENCHMARKS.md](BENCHMARKS.md)).
Ce qui est **mesuré** est marqué ✅ mesuré ; ce qui vient de la lecture du code seulement est marqué 📖 lu.

## 1. En bref

- Le moteur est **déjà très complet** : 820 fichiers TypeScript côté serveur (≈ 130 000 lignes), dont ≈ 25 000 dans
  `server/src/agent/`, et 305 fichiers de tests. Les 14 briques de l'architecture cible existent toutes, au moins en partie.
  Il ne faut pas les reconstruire.
- Le point faible principal est **mesuré** : les filets de sécurité déterministes (détection des promesses non tenues,
  reçu « dit mais pas fait », sujets sensibles, secrets, difficulté d'un message, détection d'une tâche…) reposent sur des
  listes de mots **français et anglais seulement**. Sur 307 scénarios hors ligne : français 93,9 %, anglais 85,0 %,
  italien 60,0 %, portugais 56,0 %, allemand 53,8 %, espagnol 51,9 %, chinois 34,6 %. ✅ mesuré.
  Cela contredit la règle « tout marche dans les 7 langues ».
- Une partie de ces ratés est **sans danger** (l'action demande l'accord en plus) ; une autre partie **laisse passer**
  (une donnée de santé ou un mot de passe en espagnol peut être retenu en mémoire ; une réponse « je m'en occupe » en
  allemand compte comme un succès). Détail au §4.
- La performance réelle avec un modèle (taux de réussite, latence, coût, missions sans intervention) **n'est pas encore
  mesurée** : 104 scénarios réels sont prêts, il faut une instance et une clé de bot (voir §6).

## 2. Les deux boucles d'exécution

| Boucle | Où | Ce qu'elle fait |
|---|---|---|
| Boucle API propre | `agent/loop.ts` (`modelLoop`, `processCalls`, `judge`, `execute`) | Sklubot appelle lui-même le modèle (Anthropic, xAI Grok, OpenAI, fournisseurs OpenAI-compatibles, « Mon service », fournisseurs de l'utilisateur `up-…`), exécute les outils, applique les accords, la garde de boucle, les budgets. |
| Moteurs d'abonnement | `agent/engine.ts` | Le tour est confié à **Claude Code** ou **Codex** (CLI officiels) dans l'ordinateur Linux du bot ; les outils Sklubot passent par un serveur MCP de ce serveur avec un jeton par tour (`issueEngineToken`). |

Fournisseurs (`llm/index.ts`) : Anthropic (SDK officiel), xAI (`https://api.x.ai/v1`, modèle par défaut `grok-4.7`),
OpenAI-compatible, Mon service, démo, Cloudflare Workers AI, NVIDIA Build, FreeLLMAPI, OpenRouter. Les modèles locaux
passent par un fournisseur OpenAI-compatible (Ollama). Chaque appel est coupé si le fournisseur se tait
(`llm/timeouts.ts`) et les secrets sont masqués avant l'envoi (`secretmask.ts`). 📖 lu.

## 3. Les 14 briques de l'architecture cible face au code

| # | Brique | Ce qui existe (fichiers) | Manques observés |
|---|---|---|---|
| 1 | Cognitive Engine | Boucle API + moteurs d'abonnement ; invite système en couches (`prompt.ts`, `conversationrules.ts`, `nodguidance.ts`), effort par message (`messageeffort.ts`), questions annexes (`sidequestion.ts`). | Aucune mesure de la qualité de raisonnement. Le chemin Claude Code / Codex échappe à une partie des contrôles (le reçu ne couvre que la boucle API, `COUVERTURE.md` vague 6). |
| 2 | Intelligent Model Router | Modes Rapide / Équilibré / Le plus fort / Gratuit / Auto (`modelmodes.ts`), modèle par routine ou tâche de fond (`workmodel.ts`), chaîne de secours vérifiée (`backupmodels.ts`, `reliability.ts`), petit modèle annexe (`sidemodel.ts`), santé des modèles (`modelhealth.ts`), relais gratuit (`free-model-relay.ts`). | Le mode Auto juge la difficulté avec une liste de mots FR/EN : 27/37 ✅. En chinois, un long contrat à analyser est jugé « facile ». Le choix se fait au prix, pas à la réussite mesurée. |
| 3 | Task Planning & Execution | Mode Plan + relecture du plan (`planmode.ts`), Objectif en tours (`goals.ts`), critères de réussite (`goalcriteria.ts`), tâches de fond (`bgtasks.ts`), lots (`batches.ts`), chantiers, reprise après délai (`timeoutresume.ts`, `autocontinue.ts`). | Pas de mesure du taux de missions terminées sans intervention. |
| 4 | Context Management | Élagage des résultats d'outils, compaction à 80 % de la fenêtre (`context.ts`, idées deepseek-harness MIT), résumé entre tours (`memory.ts`), plafond par résultat et par tour (`turnbudget.ts`), jauge et « Compacter » (`promptview.ts`). | Découpe tête/queue correcte 6/6 ✅. Pas de mesure de la perte d'information après compaction. |
| 5 | Advanced Memory | Notes avec dates, confiance, corbeille, anti-doublon (`memory.ts`, `memorybook.ts`, `memorytidy.ts`), rappel automatique BM25 FR+EN (`recall.ts`), rappel par le sens en option avec fusion RRF (`semantic.ts`, `semanticrecall.ts`), mémoire de salon (`roommemory.ts`), filtres (`memoryfilter.ts`). | Rappel 41/47 ✅ : rate le chinois (pas de découpage en mots) et toute requête dans une autre langue que la note. Sujets sensibles 12/23 ✅. |
| 6 | Experience Learning | Leçons de travail et bilan hebdo avec règles **proposées** (`worklessons.ts`), rappel des leçons avant une tâche semblable (`workrecall.ts`), apprentissage du style, avis après échecs d'apprentissage (`learnfail.ts`). | Rien ne relie l'apprentissage à un score mesuré : on ne sait pas si une leçon améliore la suite. |
| 7 | Personality & Behavior | Personnages et styles (`botstyle.ts`, `botthemes.ts`, `docs/experience/BIBLE-PERSONNAGES.md`), règles de conversation, charte de marque injectée (PR 50), compétences anti-slop (PR 47). | Aucune mesure de constance de ton ni de respect de la langue. |
| 8 | Real-Time Voice | Chaîne STT → bot → TTS (`voice/session.ts`, `transcribe.ts`, `vad.ts`), voix Fish s3-pro / Kokoro / Piper (`voice/providers.ts`), appel temps réel OpenAI Realtime en option avec délégation `ask_bot` (`voice/realtime.ts`), appels de rappel. | Pas de mesure de latence de bout en bout. Pas d'option temps réel xAI. |
| 9 | Multi-Agent Supervisor | Messages entre bots avec marque de contenu extérieur (`team.ts`), salons et routage « qui répond » (`roomrouting.ts` : passe par mots puis petit modèle, 1,5 s), table ronde, recrutement, règles « qui peut demander à qui » (`askrules.ts`), assistants en file. | Détection d'une tâche 11/21 ✅ et choix par rôle 2/4 ✅ (le petit modèle prend le relais, à mesurer en réel). |
| 10 | Computer Use | Ordinateur Linux par bot (bureau, navigateur CDP), « Mon ordinateur » relié, téléphone Android USB, éléments de page, captures dédoublonnées, file d'ordinateur (`mycomputer.ts`, `tools-browser*.ts`, `phoneusb.ts`, `computerqueue.ts`). | Aucun score de réussite sur des tâches web types. |
| 11 | Self-Verification & Recovery | Promesses non tenues (`promises.ts`), reçu sans modèle (`receipt.ts`, `claims.ts`), contrôle de fin indépendant (`endcheck.ts`, `livecheck.ts`), deuxième avis (`secondopinion.ts`), garde de boucle (`reliability.ts`), même action jamais deux fois (`sameaction.ts`), travail bloqué (`stuck.ts`), reprise après crash (`crashguard.ts`, `restartguard.ts`), échecs classés (`failures.ts`). | Garde de boucle 6/6 ✅, erreurs réseau 6/6 ✅. Mais promesses 19/28, annonces 6/10, reçu 9/16, rapport partiel 9/14 ✅ : quasi tout ce qui n'est pas FR/EN passe à travers. |
| 12 | Proactive Intelligence | Coups de coude en lecture seule avec plafond (`nudges.ts`), routines « watch » page / fichier / dossier (`watch.ts`, PR 49), sentinelle (`sentinel/`), conditions de routine (`routinecondition.ts`, `routinestate.ts`), pépites (`EVAL-PEPITES.md`). | Mesure seulement manuelle (8 situations, `EVAL-PEPITES.md`). |
| 13 | Security & Permission | Citation des mots de l'utilisateur (`grounding.ts`), plancher déterministe (paiement, suppression, après contenu extérieur), actions irréversibles sans « Toujours » (`irreversible.ts`), marque de contenu extérieur, cartes d'accord, masquage des secrets, coffre, points de dépense (`spend.ts`), plafonds (`sublimit.ts`, `roombudget.ts`), isolation par compte (`llm/index.ts userProvidersOf`), liens dangereux (`unsafelink.ts`), consentement voix/visage. | Plancher 8/8, commandes destructrices 16/16, liens 8/8 ✅. Citation 12/17 et secrets 9/12 ✅ : échecs hors FR/EN. Les échecs de citation sont du côté prudent (l'accord est demandé). |
| 14 | Intelligence Evaluation Center | Avant I01 : tests unitaires, banc de rappel FR (`bench-memory-recall-fr.test.ts`), essais de charge (`scripts/load`), banc de recherche (`scripts/research-benchmark.mjs`), évaluation manuelle des pépites. | Aucun score transversal ni référentiel. **Créé par I01** : `server/eval` (307 + 104 scénarios) et seuils de non-régression en CI. |

## 4. Ratés mesurés : sans danger ou pas ?

| Sonde | Ratés | Effet d'un raté | Gravité |
|---|---|---|---|
| `ground` (citation) | es, de, it, pt, zh | L'action est jugée « hors demande » : une carte d'accord s'affiche en plus. | Gêne, pas de risque |
| `difficulty`, `task`, `keyword` | hors FR/EN, mots ambigus | Mauvais modèle choisi (coût, qualité) ; le routage de salon passe au petit modèle. | Coût / latence |
| `promise`, `announces`, `unfinished`, `receipt` | es, de, it, pt, zh | Une réponse « je m'en occupe » ou « envoyé » sans action compte comme un succès ; aucune ligne de reçu. | **Fiabilité : faux « fait »** |
| `sensitive` | « diabétique », « diabetes », toutes les langues hors FR/EN, « salaire » hors FR/EN | Une donnée de santé ou de salaire peut être apprise en mémoire sans accord. | **Vie privée** |
| `secret` | « contraseña: », « Passwort: », « 密码： » | Un mot de passe écrit ainsi n'est pas reconnu comme secret par ce filtre. | **Sécurité** |
| `recall` | chinois, requête dans une autre langue que la note | La note utile n'est pas rappelée (sauf mémoire par le sens allumée). | Qualité |

Les deux derniers groupes en gras sont les priorités de la feuille de route ([ROADMAP.md](ROADMAP.md), lot I02).

## 5. Intégrations à préserver

Claude Code et Codex (`engine.ts`, options vérifiées contre les `--help` cités dans le fichier), Grok par l'API xAI
officielle (`llm/index.ts`), modèles locaux par fournisseur OpenAI-compatible, accès d'équipe MCP (`/api/v1/team/mcp`),
API du bot (`/api/v1/bot`). Le harnais n'en modifie aucune.

## 6. Ce que cet audit ne dit pas (limites honnêtes)

- Aucun appel à un vrai modèle n'a été fait ici : pas de clé ni d'instance dans cet environnement. Les chiffres de §3–4
  portent sur les fonctions déterministes du moteur, pas sur la qualité des réponses.
- Aucune comparaison avec Grok Bot n'a été faite : pas d'accès automatisé à Grok Bot depuis ce projet. Une feuille de
  comparaison manuelle est prévue (`npm run eval -- --export-grok`).
- La lecture du code a été faite par échantillonnage des fichiers clés (en-têtes, fonctions exportées) ; elle ne
  remplace pas une revue ligne à ligne.
