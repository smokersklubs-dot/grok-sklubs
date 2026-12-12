# Parité avec Grok Bot

Objectif : une parité **mesurable**, puis faire mieux sur des usages professionnels précis. Ce document sépare trois
choses qu'il ne faut jamais mélanger :

1. **Fonction présente** : la fonction existe dans le code de Sklubot (lu dans le code).
2. **Fonction décrite chez Grok Bot** : d'après sa documentation publique (`https://docs.x.ai/grok-bot`, inventaire en
   nos propres mots dans [`docs/cleanroom/04-public-docs.md`](../cleanroom/04-public-docs.md), relu le 13/11/2026).
3. **Performance comparée** : mesurée sur les mêmes tâches. **Aucune comparaison n'est établie par les preuves de ce
   dossier relues le 08/12/2026** ; voir [BENCHMARKS.md](BENCHMARKS.md) §4.

La reprise se lit dans [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md) et [BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md).
L'inventaire public de Grok Bot cité ci-dessus est une source historique du 13/11/2026, pas une nouvelle vérification
de ses capacités actuelles. Avant une comparaison, relever la version et les conditions effectivement disponibles.

Sklubot est un produit indépendant, ni affilié à xAI ni approuvé par elle ; la méthode de la salle blanche
([`docs/CLEANROOM.md`](../CLEANROOM.md)) s'applique : on décrit des comportements, on ne reprend ni code, ni textes, ni
apparence. La liste détaillée des manques, ligne par ligne, reste [`docs/COUVERTURE.md`](../COUVERTURE.md).

## Code présent et preuves disponibles, sans verdict de parité

Les mesures I01 et I02 ci-dessous proviennent des [deux référentiels datés du 07/12/2026](BENCHMARKS.md).
Leur progression mesure des **fonctions déterministes du moteur**. Elle ne mesure pas un gain de raisonnement du modèle
et ne compare aucun résultat à Grok Bot. I02 ajoute 61 cas de contrôle, ce qui explique les changements de dénominateur ;
le détail sur les 307 cas communs reste dans le référentiel. Le code est relu à `63575ce07f8e13acdcb8da230af94e961471172c`.

| Brique | Grok Bot (inventaire public historique) | Sklubot (code) | État de la preuve SKLUBOT | Mesure disponible |
|---|---|---|---|---|
| Moteur cognitif | Le système choisit le modèle, sans sélecteur visible (DOC-007) | Choix du modèle par l'utilisateur ou par mode ; Claude Code, Codex, Grok API, modèles locaux | Code présent ; qualité cognitive réelle non mesurée | Contrats de transport testés ; aucun score comparatif |
| Routeur de modèles | Choix automatique par tâche (DOC-007) | Modes + Auto par mots dans les 7 langues + secours ; sélection Rapide/Fort fondée sur le prix connu | Fonctions déterministes mesurées ; choix par réussite réelle à développer | I01 43/55 → I02 61/61 hors ligne |
| Planification | Agent qui travaille seul, routines, sous-agents | Plan, Objectif, critères, tâches de fond, lots | Code présent ; persistance et achèvement à qualifier sur plusieurs tours | Réel : non mesuré |
| Contexte | Non détaillé publiquement | Compaction, élagage, budgets | Fonctions de découpe mesurées ; perte d'information après compaction non mesurée | I01 et I02 : 6/6 hors ligne |
| Mémoire | Mémoire par agent, l'agent décide quoi garder, import par consigne, secrets vers le coffre (DOC-150 à 157) | Notes datées, rappel auto, option par le sens, filtres multilingues, écran Mémoire | Fonctions déterministes et parcours contrôlés ; rappel réel à long terme non qualifié | I01 53/70 → I02 82/86 hors ligne |
| Apprentissage | Compétence apprise par démonstration (DOC-136) | Leçons, règles et compétences proposées | Code partiel ; effet avant/après non mesuré | — |
| Personnalité | Nom, rôle, avatar, modèles d'agents | Personnages, styles, règles de conversation, charte de marque | Code présent ; constance du ton, attitude et initiative à qualifier | 7 scénarios prêts, non exécutés dans le référentiel ; couverture à élargir |
| Voix temps réel | Appels vocaux, mémos (section 10 de l'inventaire) | Chaîne STT→TTS, Fish s3-pro, Realtime OpenAI en option | Code présent ; latence et interruptions naturelles non mesurées | — |
| Multi-agent | Agent principal, équipes, délégation, sous-agents (section 9) | Équipe, salons, routage auto, table ronde, règles de délégation | Routage déterministe mesuré ; supervision réelle non qualifiée | I01 17/29 → I02 34/36 hors ligne |
| Ordinateur | Machine cloud partagée, un écran par agent (DOC-003, DOC-004) | Ordinateur par bot, navigateur, ordinateur relié, téléphone | Code présent ; parcours navigateur avec modèles simulés distinct d'une mission réelle | 7 scénarios API prêts, non exécutés dans le référentiel |
| Auto-vérification | Relecteur d'actions automatique | Reçu, promesses, contrôle de fin prudent rétabli, deuxième avis, garde de boucle | Détecteurs mesurés ; preuve de fin universelle non établie | I01 61/86 → I02 108/108 hors ligne |
| Proactivité | Routines sur horaire ou événement | Routines, watch page/fichier/dossier, coups de coude, sentinelle | Code présent ; utilité et pertinence réelles à mesurer | — |
| Sécurité | Relecteur avant chaque action, coffre, formulaire sécurisé, isolation par utilisateur (DOC-003) | Citation, plancher, irréversible, coffre, masquage, plafonds, isolation | Tests de code présents ; audit complet et campagne réelle distincts | I01 53/61 → I02 71/71 hors ligne |
| Évaluation | Non publique | Harnais `server/eval`, laboratoire `scripts/intelligence`, rapports et vérificateur | Instrumentation présente ; elle ne fournit pas à elle seule une preuve d'intelligence | 368 cas hors ligne + 104 consignes live dans `server/eval`, de portées différentes |

**Parité avec Grok Bot : non mesurée pour chacune de ces lignes.** Une fonction présente, un test déterministe ou
un contrat API réussi ne suffit pas à écrire « fonction équivalente ».

Le connecteur xAI possède désormais un réglage d'effort par modèle et un identifiant de cache de conversation
(`server/src/llm/xai.ts`, `openai-compat.ts`), couverts par des tests de contrat. Leur bénéfice en utilisation réelle
reste à mesurer. L'API Grok seule ne représente pas l'ensemble du produit Grok Bot.

Le total I02 de 98,4 % ne clôt pas tous ses critères : l'anglais reste à 92,7 %, sous la cible de 95 % par langue.
Voir [ROADMAP.md](ROADMAP.md) pour les états et la correspondance des intitulés I02/I03.

## Où Sklubot peut dépasser Grok Bot (usages pros visés)

Hypothèses historiques à prouver par la suite réelle, pas des faits ni des résultats acquis :

- **Commerce et boutique** (CRM SKLUBS, pilotage des prix, paiements avec accord) : tâches répétitives avec preuve.
- **Choix et coût du modèle** : modèles gratuits, abonnement Claude/ChatGPT, modèles locaux ; l'inventaire public historique de Grok Bot ne décrit pas de sélection manuelle comparable.
- **Auto-hébergement et données** : l'instance tourne sur le serveur du client (Coolify).
- **Traçabilité** : reçu « dit mais pas fait », journal, cartes d'accord.

La reprise actuelle porte sur l'intelligence et le comportement. Les comparaisons utilisent des fixtures synthétiques
ou publiques autorisées, sans collecte ni réutilisation des données privées SKLUBS/MEKOpack. Aucun travail
d'infrastructure n'est lancé au titre de ces hypothèses.

## Règle de communication

Tant que la feuille de comparaison n'est pas remplie, ne jamais écrire « aussi bon que Grok Bot » ou « meilleur que
Grok Bot ». Décrire séparément « code présent », « testé hors ligne », « validé avec un modèle réel » et « comparé sur
des missions communes », en citant la preuve correspondante.

Une parité par brique exige au moins **20 scénarios réels communs passés des deux côtés**, conformément à
[ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md), avec conditions, résultats, nombre d'essais et limites publiés.
Les scénarios de comportement doivent aussi couvrir les reprises, corrections, changements de consigne et contraintes
sur plusieurs messages décrits dans [BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md).
