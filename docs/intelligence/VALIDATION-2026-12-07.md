# Validation hors ligne — Real Agent Evaluation

Relevé fait le 7 décembre 2026 pour les changements de la PR #54, sur la branche `claude/intelligence-i01-verification`. Base de travail : `4999a002645121c3c9446c53ca6821743f1080e6`. Les contrôles ci-dessous portent sur le code de cette livraison, avant sa fusion.

## Résultat principal

La commande combinée a exécuté **146 tests : 146 réussis, 0 échec, 0 annulé et 0 ignoré**.

```sh
node --import tsx --test --test-timeout=120000 \
  scripts/intelligence/*.test.mjs \
  server/test/evaluation-*.test.ts \
  server/test/llm-output-limit.test.ts \
  server/test/loop-plus.test.ts \
  server/test/turn-control.test.ts
```

| Groupe | Tests réussis | Portée principale |
| --- | ---: | --- |
| Laboratoire, scénarios et missions | 44 | Notation, effets sur fichiers, nouvelle conversation mémoire, délégation, limites partagées, preuves, annulations |
| Moteurs d'abonnement | 13 | Arguments isolés, modèle choisi, délais, maintien des verrous et libération des ressources |
| Transports et compte de production | 24 | Compte propriétaire, sélection stricte, restrictions, tarification, télémétrie, protocole JSON |
| Tentative unique | 9 | Absence de rotation cachée des clés ou de repli Anthropic, refus des flux sans fin explicite |
| Télémétrie d'usage | 7 | Données manquantes, partielles ou invalides distinctes d'une consommation nulle |
| Limite de sortie | 8 | Plafonds transmis aux API, refus des valeurs invalides, préservation des motifs d'arrêt |
| Contrôle de fin et interruption existants | 41 | Régression du premier correctif, vérificateur invalide ou indisponible, URL non vérifiable, gestion des tours |

Les fournisseurs, réponses HTTP et processus CLI sont simulés. Les tests de production importent les véritables adaptateurs mais remplacent leurs dépendances externes par des doubles contrôlés ; ils utilisent des bases et fichiers temporaires. Une séquence de réponses simulées réussit les six missions en 18 appels. Ce nombre vérifie le parcours du code et ne décrit les performances d'aucun modèle réel.

## Autres contrôles

- `npm run typecheck` : contrôle TypeScript du serveur et du web réussi.
- `npm run check:size` : 2 tests réussis, sans relèvement du seuil de taille.
- `npm run check:i18n` : 19 tests réussis ; couverture française et anglaise complète.
- `npm run check:docs` : liens, titres et lignes cités valides dans 162 documents.
- `git diff --check` : aucun défaut d'espacement signalé.

Environnement local : Node.js **24.22.3**, TypeScript **7.0.2**, tsx **4.23.15**. La CI déclare Node.js 22 ; son résultat doit être vérifié pour le commit poussé. Le lancement direct `node --import tsx --test` évite la création du socket IPC du binaire `tsx` dans l'environnement de travail.

La CI appelle désormais explicitement `npm run test:intelligence` dans son job serveur. Aucun appel de modèle réel n'est ajouté à la CI.

## Ce que ces résultats n'établissent pas

Aucune campagne n'a utilisé Grok, Claude, Codex ou un modèle local réel. Aucun classement, coût réel, niveau d'autonomie ou équivalence à Grok Bot n'est mesuré ici. Les tests synthétiques de 300 cas et les six missions contrôlées restent des ensembles distincts.

L'ensemble de la suite applicative, les tests avec Docker et navigateur, les appareils mobiles et un déploiement n'ont pas été exécutés localement dans cette vérification ciblée. Le passage des 146 tests ne remplace pas ces validations. Aucune fusion dans `main` ni aucun déploiement n'est effectué par cette livraison.

Le [mode d'emploi](REAL-AGENT-EVALUATION.md) précise comment lancer une campagne réelle, les paramètres à conserver pour une comparaison et les limites des rapports de coût et de preuves.
