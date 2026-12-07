# Parité avec Grok Bot

Objectif : une parité **mesurable**, puis faire mieux sur des usages professionnels précis. Ce document sépare trois
choses qu'il ne faut jamais mélanger :

1. **Fonction présente** : la fonction existe dans le code de Sklubot (lu dans le code).
2. **Fonction décrite chez Grok Bot** : d'après sa documentation publique (`https://docs.x.ai/grok-bot`, inventaire en
   nos propres mots dans [`docs/cleanroom/04-public-docs.md`](../cleanroom/04-public-docs.md), relu le 13/11/2026).
3. **Performance comparée** : mesurée sur les mêmes tâches. **Aucune n'existe à ce jour** (pas d'accès automatisé à
   Grok Bot ; voir [BENCHMARKS.md](BENCHMARKS.md) §4).

Sklubot est un produit indépendant, ni affilié à xAI ni approuvé par elle ; la méthode de la salle blanche
([`docs/CLEANROOM.md`](../CLEANROOM.md)) s'applique : on décrit des comportements, on ne reprend ni code, ni textes, ni
apparence. La liste détaillée des manques, ligne par ligne, reste [`docs/COUVERTURE.md`](../COUVERTURE.md).

## Tableau par brique

| Brique | Grok Bot (doc publique) | Sklubot (code) | Parité fonctionnelle | Mesure disponible |
|---|---|---|---|---|
| Moteur cognitif | Le système choisit le modèle, sans sélecteur visible (DOC-007) | Choix du modèle par l'utilisateur ou par mode ; Claude Code, Codex, Grok API, modèles locaux | ✅ (plus de choix) | Réel : non mesuré |
| Routeur de modèles | Choix automatique par tâche (DOC-007) | Modes + Auto par mots (FR/EN) + secours vérifiés | 🟡 Auto fragile hors FR/EN | Hors ligne 43/55 |
| Planification | Agent qui travaille seul, routines, sous-agents | Plan, Objectif, critères, tâches de fond, lots | ✅ | Réel : non mesuré |
| Contexte | Non détaillé publiquement | Compaction, élagage, budgets | ✅ | Hors ligne 6/6 |
| Mémoire | Mémoire par agent, l'agent décide quoi garder, import par consigne, secrets vers le coffre (DOC-150 à 157) | Notes datées, rappel auto, option par le sens, import Grok, filtres sensibles, écran Mémoire | ✅ fonctions ; 🟡 filtres hors FR/EN | Hors ligne 53/70 |
| Apprentissage | Compétence apprise par démonstration (DOC-136) | Leçons, règles proposées, compétences proposées ; pas d'apprentissage par démonstration | 🟡 | — |
| Personnalité | Nom, rôle, avatar, modèles d'agents | Personnages, styles, charte de marque, galerie de modèles | ✅ | Réel : 7 scénarios |
| Voix temps réel | Appels vocaux, mémos (section 10 de l'inventaire) | Chaîne STT→TTS, Fish s3-pro, Realtime OpenAI en option | 🟡 pas de mesure de latence | — |
| Multi-agent | Agent principal, équipes, délégation, sous-agents (section 9) | Équipe, salons, routage auto, table ronde, règles de délégation | ✅ | Hors ligne 17/29 |
| Ordinateur | Machine cloud partagée, un écran par agent (DOC-003, DOC-004) | Ordinateur Linux par bot, navigateur, Mon ordinateur, téléphone | ✅ | Réel : 7 scénarios |
| Auto-vérification | Relecteur d'actions automatique | Reçu, promesses, contrôle de fin, deuxième avis, garde de boucle | ✅ fonctions ; 🟡 hors FR/EN | Hors ligne 61/86 |
| Proactivité | Routines sur horaire ou événement | Routines, watch page/fichier/dossier, coups de coude, sentinelle | ✅ | — |
| Sécurité | Relecteur avant chaque action, coffre, formulaire sécurisé, isolation par utilisateur (DOC-003) | Citation, plancher, irréversible, coffre, masquage, plafonds, isolation testée route par route (21/21) | ✅ | Hors ligne 53/61 |
| Évaluation | Non publique | Harnais I01, 411 scénarios, seuils en CI | ✅ (côté Sklubot) | — |

Légende : ✅ fonction présente · 🟡 présente avec un manque mesuré ou une partie absente · ❌ absente.

## Où Sklubot peut dépasser Grok Bot (usages pros visés)

Hypothèses à prouver par la suite réelle, pas des faits :

- **Commerce et boutique** (CRM SKLUBS, pilotage des prix, paiements avec accord) : tâches répétitives avec preuve.
- **Choix et coût du modèle** : modèles gratuits, abonnement Claude/ChatGPT, modèles locaux ; Grok Bot ne laisse pas choisir.
- **Auto-hébergement et données** : l'instance tourne sur le serveur du client (Coolify).
- **Traçabilité** : reçu « dit mais pas fait », journal, cartes d'accord.

## Règle de communication

Tant que la feuille de comparaison n'est pas remplie, ne jamais écrire « aussi bon que Grok Bot » ou « meilleur que
Grok Bot ». On peut écrire « fonction équivalente présente » pour une ligne ✅.
