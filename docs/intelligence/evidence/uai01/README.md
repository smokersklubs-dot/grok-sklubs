# UAI01 — preuves de la première livraison testable

## Code qualifié

- Branche : `feat/uai01-adaptive-journey-1214`.
- Code publié et requalifié pour le parcours API/navigateur : [`f37b62c0bce582c228747709a2e19ad0368d3742`](https://github.com/smokersklubs-dot/grok-sklubs/commit/f37b62c0bce582c228747709a2e19ad0368d3742).
- Base de stabilisation intégrée : PR [226](https://github.com/smokersklubs-dot/grok-sklubs/pull/226), commit `8c62e8cabeaf0b075f25bf11a066fd13b8ac1cd9`, ainsi que `main` à `d667c6d3ec9a76ee8ed34ea277aa65b08ca2fb15`.
- Environnement local : Node `v24.24.0`, base SQLite temporaire, API Hono, application Vite et Chromium réels.
- Le commit suivant actualise uniquement ce répertoire de preuves ; il ne modifie pas le code qualifié.

La publication a utilisé l'API GitHub, le transport Git local ne disposant pas d'identifiants d'écriture. L'arbre publié `46d0ee87eebe45ec700926a0ad816feb949a829b` est strictement identique à l'arbre local archivé `cbda979ea00c2a066f075fba2d7affb7dc76aa27`. Les contrôles de construction et les régressions ont été exécutés sur le commit local `1535a6ac7f9aa01723518f071848e564a9a36fde` ; une comparaison Git avec le commit publié est vide hors du répertoire de preuves. Les tests API et navigateur ont ensuite été réexécutés sur le SHA publié. Cette correspondance est conservée dans `validation.json`.

Le [rapport navigateur](qualification.json) enregistre `source.dirty=false`, les empreintes des fichiers concernés et `sourceUnchanged=true` en fin de parcours. Les preuves générées sont exclues de la mesure de propreté des sources. Le rapport est une preuve d'exécution locale reproductible, pas une attestation indépendante de production.

## Résultats réellement obtenus sur ce code

| Contrôle | Résultat | Preuve |
| --- | --- | --- |
| Nouveau parcours : API, base, droits, outils, export, corbeille et horloge | 18 tests réussis, 0 échec, 0 ignoré | [api-tests.tap](api-tests.tap) |
| Régressions serveur ciblées | 180 tests réussis, 0 échec, 0 ignoré | `server-regressions.tap` (non versionné dans ce lot) |
| Parcours dans l'application réelle | 9 étapes réussies, 0 échec | [qualification.json](qualification.json) |
| Outillage d'évaluation hors ligne | 92 tests réussis, 0 échec, 0 ignoré | `intelligence-tests.log` (non versionné dans ce lot) |
| Vérificateur de release et tests des exercices de restauration | 25 tests réussis, 0 échec, 0 ignoré | `release-check-tests.log` (non versionné dans ce lot) |
| Types serveur et web | Réussi | `typecheck.log` (non versionné dans ce lot) |
| Construction serveur et web | Réussi | `build.log` (non versionné dans ce lot) |
| Limite de taille des fichiers | 2 tests réussis | `size.log` (non versionné dans ce lot) |
| Contrôles de langues | 20 tests réussis | `languages.log` (non versionné dans ce lot) |
| Palette | 160 feuilles de style contrôlées, aucun écart signalé | `palette.log` (non versionné dans ce lot) |
| Contrastes des tokens | 142 paires validées | `contrast.log` (non versionné dans ce lot) |

Les commandes, durées et codes de sortie des contrôles de construction sont conservés dans [validation.json](validation.json). Les régressions serveur couvrent notamment continuité, tâches, corbeille, synthèse quotidienne, commandes, reçus d'action, isolation des répertoires de tests et migrations. Elles ne constituent pas l'intégralité des tests serveur du dépôt.

Une grande campagne web supplémentaire a été interrompue sans résumé final ; aucun succès de suite web complète n'est retenu. La réception globale demeure du ressort des résultats complets de CI sur le candidat publié.

## Ce que démontre le parcours navigateur

Le chat passe réellement par les outils natifs `personal_plan_list`, `personal_plan_save` et `personal_plan_update`. Le test ouvre la vraie destination Missions, utilise les filtres, retire le mercredi dans le chat, coche des séances, recharge, tente un accès avec un autre compte et redémarre le processus serveur. Une nouvelle session récupère les mêmes objets. À 390 px, les contrôles tactiles fonctionnent sans débordement horizontal constaté.

Le retrait du vendredi dans l'interface laisse deux séances non placées visibles et préserve les engagements fixes. Le lien source revient au message utilisateur réellement enregistré.

État final contrôlé : **1 plan, 6 tâches canoniques, 6 liens de planning, 2 séances terminées, aucun goal ni routine ajouté**. Le second bot présent appartient au second compte synthétique utilisé pour tester l'isolation. Aucune erreur JavaScript, aucune tentative de réseau externe côté serveur ou navigateur.

## Captures de l'application raccordée

| Capture | Vue |
| --- | --- |
| [01-chat-native-plan.png](01-chat-native-plan.png) | Conversation réelle après l'appel des outils natifs |
| [02-desktop-both-contexts.png](02-desktop-both-contexts.png) | Études et musique dans Missions, engagements fixes visibles |
| [03-desktop-corrected-week.png](03-desktop-corrected-week.png) | Mercredi retiré ; séances replacées avec les mêmes identifiants |
| [04-desktop-after-server-restart.png](04-desktop-after-server-restart.png) | Reprise après redémarrage du serveur et nouvelle session |
| `05-mobile-real-planning.png` (non versionnée dans ce lot) | Vue mobile Chromium 390 × 844 |
| `06-mobile-human-completion.png` (non versionnée dans ce lot) | Accomplissement d'une deuxième séance par un vrai geste tactile simulé |

![Planning après correction du mercredi](03-desktop-corrected-week.png)

## Limites de réception et étapes restantes

**Les décisions du modèle sont scriptées localement.** Le test ne mesure pas la compréhension d'un véritable modèle, sa capacité à extraire les contraintes d'une demande libre ou sa fiabilité sur l'ensemble des profils du master plan.

L'horloge de planning de cette fixture est explicitement fixée au **14 décembre 2026 à 08:00, Europe/Paris**. Le test supplémentaire de correction jeudi vérifie qu'une séance restante n'est pas replacée dans le passé. Les captures sont des sorties de ce scénario daté, pas l'emploi du temps réel d'une personne.

La CI complète du candidat doit être lue sur son propre SHA. Les succès de branches antérieures ne sont pas repris comme validation de cette livraison. Le nouveau parcours est ajouté au job `qualification` existant ; les tests serveur sont découverts automatiquement par le job serveur. La PR reste en brouillon tant que la réception globale n'est pas acquise.

Restent à qualifier séparément : vrai modèle connecté, téléphone physique iPhone/Android, déploiement de préproduction/Coolify et tests d'infrastructure exigés par la release globale. La réception Pixel Close complète contre toutes les références et les 300 scénarios proposés dans le master plan n'ont pas été exécutés dans ce lot.

## Reproduction

Le guide du parcours `UAI01-ADAPTIVE-JOURNEY.md` n'est pas versionné dans ce dépôt ; les commandes, raccordements et le scénario manuel devront y être repris avant publication du guide. Aucun modèle externe n'est nécessaire pour reproduire les preuves scriptées.
