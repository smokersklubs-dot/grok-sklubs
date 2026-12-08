# Cartographie Sklubot ↔ Contabo (AI OS)

État au 08/12/2026. Document complet tenu par le propriétaire (privé) : la cartographie publiée le 08/12.

## Règle

L'intelligence est centrale, sur Contabo : orchestrateur, mémoire (L1, L2), apprentissage (L4), laboratoire (L5),
Skill Factory (L3), évaluation des modèles, supervision du VPS. Sklubot est l'application cliente : il affiche, il
demande et il fait approuver. Il ne calcule, ne mesure et n'apprend rien de son côté.

- Sklubot passe par l'orchestrateur avec la clé client `sklubot`, gardée dans Coolify (`CONTABO_ORCHESTRATOR_TOKEN`),
  jamais dans le navigateur ni dans GitHub.
- Aucune donnée SKLUBS ou MEKOpack n'est envoyée au centre pour être collectée, indexée ou apprise.
- Aucune récupération du raisonnement interne de modèles tiers, aucun entraînement sur des réponses de modèles
  propriétaires sans droits écrits.

## Fonctions communes

| Fonction | Contabo | Sklubot |
| --- | --- | --- |
| Appel à Qwen | Orchestrateur (`/v1/jobs`, façade OpenAI, MCP), file unique, budgets | `qwen-private.ts` passe par l'orchestrateur (PR 101) |
| Apprentissage de Qwen | L2 livré, L4 et L5 prévus | Rien (la PR 106 est fermée : elle doublonnait) |
| Bancs d'évaluation | Banc caché `missions/work-bench.json`, missions IM-B10 | Affichage seulement (Intelligence Center) |
| Mémoire | L1 : expériences des missions de l'orchestrateur | Notes des bots pour leurs utilisateurs (une autre mémoire) |
| Leçons, règles | L2 : procédures activées par le propriétaire | `worklessons.ts` pour les bots cloud |
| Compétences | L3 prévue | Catalogue et approbation |
| Routeur de modèles | Modes Qwen, adaptation du raisonnement | Modèles cloud des bots |

## Intelligence Center (Sklubot)

`server/src/intelcenter.ts`, `GET /api/intelligence-center` (propriétaire et opérateurs), écran
`web/src/components/IntelligenceCenter.tsx`, ouvert depuis le Centre de commandement.

- Premier écran : état du cerveau central (`GET /v1/capabilities`, lu toutes les 15 s au plus), modèle servi, version,
  file d'attente, modes ouverts à Sklubot.
- Grille des modèles (Qwen4 moteur principal, Claude, Codex, modèles open source) sur 8 critères : toutes les cases
  sont « À évaluer » tant qu'un banc central n'a pas publié de résultat. Aucun score n'est inventé.
- À venir quand le centre les exposera : résultats des bancs, liste des procédures L2 à approuver, résumé des
  expériences L1 (sans contenu de conversation), catalogue des compétences L3.
