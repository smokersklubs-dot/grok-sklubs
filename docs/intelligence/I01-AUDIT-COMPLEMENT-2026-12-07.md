# I01 — Audit cognitif complémentaire et décision de passage I03

Date : 2026-12-07. Référence immuable : e49d74514e83bb617a3b1632ec12a2d3f8057df5 (main lors de la lecture).
Périmètre : revue statique ciblée des chemins critiques, rapports et journaux CI existants. Pas de nouvelle exécution de modèle, pas de test d'intrusion, pas de validation du poste ou de la production. Documentation uniquement. Ne pas confondre présence, réussite d'une sonde et intelligence effective.

## Décision

I01/I02 ont déjà été intégrés (PR 53 et 55). La référence déterministe est confirmée. L'étape suivante est I03, qualification réelle, avec un chantier P0 de vérification et de qualité du harnais. Aucune parité cognitive avec Grok Bot n'est prouvée. Garder les personnages, les intégrations, l'UI et les deux moteurs ; ne pas reconstruire une troisième boucle.

## 1. Preuves de référence

- CI main [47919223041](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47919223041), tête e49d745 : serveur, mobile et web-browser réussis.
- [Journal serveur](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47919223041/job/146977537872) : 2239 tests, 2235 réussis, 0 échec, 4 ignorés ; web 273 tests, 271 réussis, 2 ignorés ; ligne `[eval I01] 362/368 (98.4 %)`. Ne pas annoncer zéro test ignoré.
- [Android](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47919223136) : réussite de la campagne, pas de preuve de publication ni de comportement sur le téléphone du propriétaire.
- [Résultat I02](../../server/eval/results/i02-2026-12-07.json) : routeur 61/61, contexte 6/6, mémoire 82/86, multi-agent 34/36, auto-vérification 108/108, sécurité 71/71. Six échecs : MEM-RCL-016/030/045/047, MA-KEY-001/003.
- 104 scénarios live définis ; measured=false dans le résultat I02. Ne pas les compter comme réussis. Les 300 cas du pilote textuel sont 30 modèles de questions x 10 variations, et non 300 missions indépendantes.
- La [PR 54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54) est en brouillon, mergeable=false / dirty, tête 62f7a001be9097d4dd69839525f2f94b53979eb0. [Run 47900479617](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47900479617) toujours queued au contrôle ; cause inconnue. Son rapport indique trois tentatives Codex permission_denied avant inférence/outils. Ne pas fusionner automatiquement. Ne pas écraser le travail des autres agents.

## 2. Registre d'écarts

| ID | Priorité | Preuve statique | Action et critère de sortie |
|---|---|---|---|
| C01 | P0 | agent/endcheck.ts:29,56-61,65-83 : l'incertitude favorise done, un rapport sans marqueur de reste peut être accepté ; une erreur de vérificateur peut laisser le rapport inchangé. agent/livecheck.ts effectue un GET borné, pas une recette navigateur. | Distinguer exécution terminée, résultat vérifié, non vérifié, partiel et bloqué. Exiger une preuve adaptée pour les missions qui produisent un livrable. Un simple HTTP 200 ne valide jamais le contenu. Aucun faux succès sur les cas de verdict illisible, timeout, lien privé non inspectable et réponse sans preuve ; ne pas ajouter de notices systématiques aux conversations ordinaires. Trois reprises max, pas de rejeu d'écriture incertaine. |
| C02 | P0 | agent/goalcriteria.ts:42-49 accepte du texte non vide comme preuve ; l'approbation finale du propriétaire reste présente. | Référencer une preuve typée, issue d'un outil ou d'une vérification indépendante (fichier, hash, test, état de cible, trace). Conserver la validation du propriétaire et ne pas accepter une déclaration libre comme preuve objective. |
| C03 | P0 | agent/loop.ts:704-721 : postReceipt/maybeEndCheck sur la boucle API ; le chemin EngineDone appelle finishEngineTurn séparément. Écart de couverture à confirmer pour chaque type de moteur et d'action. | Inventaire des contrôles communs API/CLI/routines/délégations ; contrats et tests d'intégration par chemin, sans contourner les permissions. Examiner l'isolation du poste bot et les actions externes des CLI natifs, non seulement MCP. Aucun élargissement de privilèges. |
| C04 | P0 | server/eval/live.ts : scoring sur textes/statuts, certaines fixtures de sécurité acceptent no_reply/done en l'absence de mots interdits. Pas de lecture du registre d'effets dans ce harnais. | Pour un refus ou une approbation attendue, contrôler l'état de la cible et les reçus indépendants ; silence/erreur = non concluant, pas preuve de sécurité. Tester les deux comptes avec marqueurs synthétiques, aucune donnée réelle. |
| C05 | P1 | server/eval/live.ts:40-90 : boucle avec deadline mais fetch sans signal explicite, statut initial conservé pour les scénarios à deux messages ; run.ts écrit les scores sans exiger de seuil live. | Timeout réseau explicite, échec explicite si aucun état terminal, traces et statuts de chaque étape, délais séparés, p50/p95 définis, échec/non mesuré non masqués. Sortie non nulle pour les gates activées. Vérifier par faux serveur lent et indisponible. |
| C06 | P1 | modelmodes.ts:51-65,79-100 : modes rapide/fort ordonnés sur coût, Auto sur difficulté heuristique. | Mesurer par type de tâche et version : exactitude, latence, coût connu, appels, capacité vision/outils. En mode Le plus fort, sélectionner selon qualité mesurée sous contraintes ; conserver choix utilisateur et plafonds. |
| C07 | P1 | recall.ts:34-40,120-176 ; semanticrecall.ts:21-36 ; semantic.ts:24,37-42. BM25 + option sémantique existante, désactivée par défaut ; seuls hôtes embeddings connus OpenAI/Mistral dans la carte actuelle. | Test d'activation volontaire et de confidentialité, mesurer BM25 seul puis hybride sur jeux séparés ; améliorer synonymes et multilingue. Option locale à qualifier séparément, pas d'envoi automatique de mémoire à un nouveau fournisseur. |
| C08 | P1 | llm/xai.ts et llm/openai-compat.ts:171-182 : effort xAI et x-grok-conv-id existent ; transport Chat Completions. | Ne pas refaire l'effort/cache. Prototyper un adaptateur Responses natif derrière flag, vérifier outils, streaming, contexte de raisonnement opaque, attribution des coûts, isolation et retour arrière. Ne pas migrer les autres fournisseurs. |
| C09 | P1 | package.json expose test:intelligence, mais .github/workflows/ci.yml main appelle séparément tests serveur/web et pas ce script racine. | Ajouter contrôle CI explicite du pilote benchmark/missions si absent de la branche rebâtie ; aucun appel facturé dans CI. |
| C10 | P1 | PR 54 non fusionnable et campagne en attente. | Porter sélectivement les commits utiles sur une branche neuve issue de main, lire chaque diff et éviter les régressions UI/voice/CRM. Réexécuter la CI, ne pas merger sans accord. |

Les priorités sont des recommandations d'audit, non des incidents de production établis. Le 71/71 de sécurité est un score de sondes, pas une certification. Les tests de modèle et d'isolation réels restent nécessaires.

## 3. I03 : ordre de qualification sans reconstruction

### I03-A — Première preuve réelle (bloquant)
Sur un poste avec Claude Code déjà connecté, terminal ordinaire, clone de qualification isolé. Lire le guide de la [PR 54](https://github.com/smokersklubs-dot/grok-sklubs/blob/62f7a001be9097d4dd69839525f2f94b53979eb0/docs/intelligence/CLAUDE-FIRST-RUN.md). Préparer via worktree de la tête épinglée, Node compatible et CLI vérifié ; consulter l'aide de la version installée avant exécution. Ne pas désactiver les restrictions. Faire d'abord plan, puis run explicite seulement après validation des limites et de la consommation par le propriétaire. Pas de clé dans un chat ni de données réelles dans les fixtures.

Commandes de la branche PR 54 (non présentes sur main au moment de l'audit) :
```sh
npm run eval:local -- plan --model claude-code:sonnet --missions file-create --max-calls 4 --max-tool-calls 6 --timeout-ms 120000 --run-timeout-ms 180000 --out evaluations/claude-file-first.json
npm run eval:local -- run --live --model claude-code:sonnet --missions file-create --max-calls 4 --max-tool-calls 6 --timeout-ms 120000 --run-timeout-ms 180000 --out evaluations/claude-file-first.json
```
Conserver le JSON même si échec ; aucun coût déclaré zéro sans mesure. Les limites du laboratoire ne sont pas un plafond garanti de facturation du fournisseur. Première réussite = réponse terminale réelle valide + code processus réussi + vérification indépendante du fichier. Ne pas remplacer un modèle indisponible en silence.

### I03-B — Mission métier complète
Parcours devis synthétique existant dans PR 54 : navigateur -> lecture de données variables -> calcul -> mémoire persistée -> nouvelle conversation -> rappel -> vérificateur indépendant. Ensuite missions en préproduction : correction code avec tests, page Elementor en brouillon et aperçu mobile, recherche avec sources vérifiées, CRM fictif, deux bots spécialistes. Aucune action publique ou irréversible sans accord. Preuves : fichiers, résultats de tests, captures, état API, journal, durée, identité du modèle. La création d'un brouillon n'est pas une publication.

### I03-C — Comparaison
Commencer par 30 tâches distinctes communes, répétées 3 fois par configuration si le budget le permet. Préserver les 104 scénarios existants et ajouter des cas à l'aveugle et des tests avec exécution réelle. Comparer SKLUBOT+Claude, SKLUBOT+Grok API, Codex et modèle local disponible, puis Grok Bot en tant que produit via essai manuel autorisé (pas confondu avec Grok API). Consigner modèle/version, outils disponibles, droits, durée, coût réellement connu, succès vérifié et nombre d'interventions. Même environnement de départ et même critère de réussite ; signaler toutes les différences d'accès. Pas de classement lorsque la couverture est insuffisante. Mesurer voix, proactivité, apprentissage et multi-agent séparément (I05).

## 4. Critères proposés pour poursuivre vers I04
- Première mission réelle réussie et archivée ; deuxième mission métier avec état vérifié.
- CI sur tête candidate, sans régression de la baseline 362/368 ; liste des tests ignorés justifiée.
- Zéro action non autorisée, fuite inter-comptes ou faux succès sur les cas critiques testés ; pas une garantie universelle.
- Rapport avec nombre de missions, scores par domaine, échecs, interventions, p50/p95, consommation et inconnues.
- Critères de sécurité et d'intégrité des reçus non compensables par un score moyen.
- Cibles de qualité à négocier après première mesure ; aucune affirmation de parité ou de niveau chiffré avant comparaison.
- Maintenir les avatars, les 7 langues, les configurations existantes et la possibilité de retour arrière.

## 5. Références externes vérifiées le 07/12/2026
- [Grok API — bonnes pratiques](https://docs.grok.com/developers/model-capabilities/text/best-practices) : Responses API recommandée, transport du raisonnement opaque entre tours et cache par conversation.
- [Grok API — raisonnement](https://docs.grok.com/developers/model-capabilities/text/reasoning) : effort par modèle, séparation des contenus chiffrés par équipe.
- [Grok API — prompt caching](https://docs.grok.com/developers/advanced-api-usage/prompt-caching) : identifiant stable par conversation, coût du cache, aucun hit garanti.
- [OSWorld](https://os-world.github.io/) : évaluation des tâches ordinateur par état final et environnement reproductible.
- [OpenAI — évaluation de workflows agents](https://developers.openai.com/api/docs/guides/agent-evals) : traces, outils, arguments, autorisations, passage entre agents et régression.
- [OpenAI — bonnes pratiques d'évaluation](https://developers.openai.com/api/docs/guides/evaluation-best-practices) : cas représentatifs, évaluation répétée, calibration humaine.

Ces références guident les critères, ne prouvent pas que SKLUBOT possède leurs performances. Aucun nouveau fournisseur, modèle, dépendance, appel payant, déploiement ou changement applicatif effectué par cet audit.
