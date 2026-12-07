# Architecture cognitive

Vue d'ensemble des 14 briques et de leurs liens. Détail de l'existant : [CURRENT-ARCHITECTURE-AUDIT.md](CURRENT-ARCHITECTURE-AUDIT.md).

## Le trajet d'un message (aujourd'hui, lu dans le code)

1. **Entrée** : message du propriétaire, d'un membre, de l'API, d'un canal (Telegram…), d'une routine ou d'un autre bot
   (`agent/loop.ts submit*`, `enqueue`). L'origine décide de la prudence du tour (API, contenu extérieur = prudent).
2. **File et voies** : une file durable par bot, plusieurs fils en parallèle (`lanes.ts`, `turnlocks.ts`), pause et reprise.
3. **Choix du modèle** : conversation → mode du bot → routine / travail de fond (`workmodel.ts`, `modelmodes.ts`).
4. **Contexte** : invite système en couches (`prompt.ts`), mémoire rappelée (`recall.ts`), leçons (`workrecall.ts`),
   compétences, règles, charte de marque ; compaction si besoin (`context.ts`).
5. **Boucle** : boucle API (`modelLoop`) ou moteur d'abonnement (`engine.ts`, Claude Code / Codex + MCP).
6. **Chaque outil** passe par `judge` : citation des mots de l'utilisateur, plancher, irréversible, règles, relecteur,
   marque de contenu extérieur, point de dépense ; puis `execute`, garde de boucle, même action jamais deux fois.
7. **Fin de tour** : promesses non tenues, reçu, contrôle de fin pour le travail sans témoin, apprentissage (notes,
   style), leçons à la fin d'un objectif.

## Cible

Garder ce trajet. Ajouter autour de lui :

- un **Centre d'évaluation** (fait en I01 : `server/eval`) qui mesure chaque étape déterministe et le tour réel ;
- des **détecteurs dans les 7 langues** à chaque étape où un mot décide (I02) ;
- un **routeur appris** qui lit les taux mesurés (I04) ;
- un **apprentissage relié au score** (I06).

Aucune nouvelle boucle, aucun moteur parallèle : les améliorations se font dans les fichiers cités.
