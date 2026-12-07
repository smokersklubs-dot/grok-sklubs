# I03 — Real Intelligence Qualification : rapprochement et première tentative

## Résultat établi

La PR nº 54 a été réconciliée avec `main` au commit **a3fd0f1cba69411f7534fbce0a786b098eea038d**. GitHub a confirmé `mergeable: true` après la mise à jour. La PR reste en brouillon, sans fusion dans `main` ni déploiement.

La première tentative I03 d’exécution réelle a été lancée depuis cette version propre, avec `codex:gpt-6.2-sol`. **Elle a échoué avant toute réponse du modèle et avant toute action d’outil observée**, avec le diagnostic natif `permission_denied`. Ce résultat qualifie un blocage d’accès au moteur ; il ne mesure pas le niveau d’intelligence du modèle.

- [PR nº 54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54)
- [Commit du code qualifié](https://github.com/smokersklubs-dot/grok-sklubs/commit/a3fd0f1cba69411f7534fbce0a786b098eea038d)
- [Rapport natif conservé sans modification](runs/2026-12-07/i03/codex-file-first.json)
- [Guide du premier lancement Claude Code](CLAUDE-FIRST-RUN.md)

## 1. Résolution de la PR

Le rapprochement conserve les deux parents : la tête précédente de PR nº 54, `62f7a001be9097d4dd69839525f2f94b53979eb0`, et le `main` vérifié, `e49d74514e83bb617a3b1632ec12a2d3f8057df5`. Aucun historique n’a été réécrit.

Les quatre conflits textuels ont été résolus :

| Fichier | Décision vérifiée |
| --- | --- |
| `server/src/convshareroutes.ts` | Conserver les nouvelles opérations sur les fils de conversation et le parseur de corps JSON validé de la PR. |
| `server/test/wave10-context.test.ts` | Conserver une limite de fournisseur fixe après calibration initiale, avec preuve que la reprise utilise le même modèle, le même prompt, les mêmes outils et un historique réellement réduit. |
| `web/src/components/AccountRecovery.tsx` | Conserver chargement, reprise, erreurs et isolation des réponses ; conserver aussi le masquage SMTP sans requête pour un compte connu comme non propriétaire du serveur. |
| `web/src/components/Sidebar.tsx` | Conserver focus et fermeture clavier sur mobile, les boîtes de dialogue actuelles, l’accès au compte en barre réduite et la déconnexion mobile. |

Les changements xAI d’effort et de cache, les nouvelles fonctions de l’application et les contrôles d’authentification des moteurs présents dans `main` sont conservés. La politique de vérification indépendante déjà proposée par PR nº 54 reste une proposition de cette branche ; cette intervention ne l’active pas en production.

## 2. Défauts supplémentaires corrigés pendant I03

### Installation de test qui changeait les dépendances

La commande `npm install --no-save playwright@1.56.1`, exécutée après `npm ci`, pouvait recalculer l’arbre de dépendances. Dans l’environnement observé, noVNC est passé de la version verrouillée **1.5.0** à **1.7.0**. Ses anciens chemins d’import n’étaient plus exportés : la page complète de compte ne se chargeait plus pendant le test 2FA.

Playwright **1.56.1** est maintenant une dépendance de développement exacte, avec son verrouillage. Les trois jobs de CI utilisent `npm ci`, puis `npx --no-install playwright install --with-deps chromium`. Le guide local est aligné. Aucune entrée préexistante du verrouillage n’a changé de version. La page de compte et les 18 tests UI réussissent après réinstallation depuis le verrouillage.

### Compteurs Codex remplaçables après la fin

Un second événement terminal Codex était accepté et pouvait remplacer les compteurs du premier. Les événements terminaux dupliqués, les nouveaux débuts de tour, les réponses et actions natives après la fin sont désormais refusés. Les premiers compteurs valides sont conservés et les données privées tardives ne sont pas ajoutées au rapport. Les deux nouvelles régressions échouaient avant correction ; les 18 tests de l’hôte local passent après correction.

### Réponse JSON/HTML comptée comme réponse vide terminée

La suppression du relais JSON spécial dans `main` a révélé un ancien test devenu incompatible. Le contrat a été clarifié : une requête qui attend un flux SSE refuse explicitement une réponse JSON ou HTML. Le corps annoncé incorrect est annulé avant lecture et n’est pas repris dans l’erreur. Un flux sans événement de réponse reconnu échoue également. Les vrais flux SSE, y compris ceux dont l’en-tête est absent, restent acceptés. Les témoins positifs sur un domaine de tunnel restent présents ; l’ancienne adaptation spéciale n’a pas été réintroduite.

Les nouveaux tests ont reproduit deux refus manquants avant correction. Les 29 tests ciblés de consommation, appel unique, limites et xAI passent après correction.

### Faux accord entre travailleur et vérificateur

Le parcours devis pouvait réussir alors que le travailleur transmettait une mauvaise valeur : le vérificateur lisait la bonne valeur dans Chromium et déclarait quand même être d’accord. Le laboratoire refusait insuffisamment cette contradiction.

Un accord qui modifie la référence ou la quantité proposées est maintenant refusé avec `review_inconsistent`. La régression atteint réellement Chromium, la sauvegarde et le rappel mémoire avant de tester le refus. Les variantes « mauvaise référence » et « mauvaise quantité » sont couvertes. Le parcours complet de 10 tests réussit, sans réduire les contrôles ni les plafonds.

## 3. Validation du code

| Contrôle local | Résultat conservé |
| --- | --- |
| Tests d’intégration serveur ciblant fusion, moteurs, télémétrie et xAI | **133 réussis, 0 échec, 0 ignoré** |
| Tests du laboratoire hors ligne | **56 réussis, 0 échec, 0 ignoré** |
| Actions, erreurs, clavier et affichage UI | **18 réussis, 0 échec, 0 ignoré** |
| Parcours Chromium → mémoire → nouvelle conversation → vérificateur | **10 réussis, 0 échec, 0 ignoré** |
| Vérification des types web et serveur | Réussie |
| Compilations web et serveur | Réussies |
| Liens et références de documentation | 190 documents contrôlés |
| Tests des langues | 20 réussis |
| Limites de taille des fichiers | 2 tests réussis, seuils inchangés |

Les [journaux et leur manifeste](runs/2026-12-07/i03/checks/manifest.json) rattachent les résultats locaux au code testé. Le test Chromium local utilise le binaire officiel Headless Shell installé par Playwright, choisi avec `EVALUATION_CHROMIUM_PATH` : aucun argument de sécurité n’a été modifié. Les réponses des modèles dans ces tests automatisés sont simulées.

La nouvelle [CI de la PR](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573) a réellement démarré. Son [job qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/job/147020047691) a réussi **29 tests** : 10 de parcours, 1 de tableau de bord et 18 d’interface, sans échec ni test ignoré. Les [preuves de cette qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/artifacts/16110690158) sont attachées à cette exécution.

Au point de contrôle de rédaction, le job mobile a aussi réussi ; les jobs serveur et galerie ainsi que la recette Android poursuivent leur exécution. Le statut actualisé de la CI doit être lu dans la PR. **Les résultats de jobs déjà terminés ne valent pas une réussite anticipée de toute la CI.**

## 4. Première tentative réelle d’appel au moteur

Lancement le **7 décembre 2026 à 23 h 11 min 58 s, heure de Paris**, depuis une copie propre de `a3fd0f1` (`source.dirty: false`). Le CLI Codex est présent et sa commande officielle de statut déclare une connexion ChatGPT. Aucun fichier d’authentification n’a été ouvert ni copié. Le test passe par le transport de production de SKLUBOT et `engineAsk`, avec un compte et des fichiers temporaires dédiés ; il ne teste pas la boucle complète ni l’ordinateur de l’application déployée.

```sh
npm run eval:local -- run --live --model codex:gpt-6.2-sol --missions file-create --max-calls 4 --max-tool-calls 6 --timeout-ms 120000 --run-timeout-ms 180000 --out evaluations/i03-codex-file-first.json
```

| Mesure observée | Résultat |
| --- | --- |
| Missions demandées | 1, `file-create` |
| Tentatives d’appel du moteur | 1 |
| Appels réussis | **0** |
| Actions d’outils exécutées | **0** |
| Fichier final observé | Aucun (`null`) |
| Diagnostic natif | `permission_denied`, sous-systèmes `daemon` et `permissions` |
| Code de sortie du processus | 1 |
| Durée de la tentative d’appel | 5 934 ms |
| Tokens effectivement rapportés | Inconnus |
| Coût effectivement mesuré | Inconnu (`null`) |

Le rapport signale `transport_error` pour la mission et conserve la cause native plus précise. Son empreinte `evidenceHash` a été recalculée et vérifiée. Le `passRate: 0` de ce rapport signifie qu’aucune mission n’a abouti ; **ce n’est pas une note d’intelligence**, puisqu’aucune réponse de modèle n’a été observée.

Claude Code n’est pas installé dans cet environnement de travail. L’accès au navigateur local a également répondu qu’il nécessitait la conversation ouverte dans le navigateur d’origine avec l’extension connectée. Cela ne remet pas en cause l’installation Claude indiquée par l’utilisateur sur son propre PC. Aucun accès aux données SKLUBS, aucun changement de permission et aucun repli sur un autre modèle n’ont été tentés.

## 5. Action suivante, déjà préparée pour le PC Claude

Depuis un terminal normal du PC où `claude` répond déjà, le [guide Claude](CLAUDE-FIRST-RUN.md) crée une copie distincte du projet et lance `file-create` avec les mêmes plafonds. Une session Claude Code peut préparer ce travail, mais il ne faut pas retirer une protection d’imbrication pour lancer le CLI depuis lui-même.

Une réussite exige simultanément la lecture indépendante du contenu `INV-042` dans le fichier, les reçus d’outils autorisés, les contrôles de mission réussis, un terminal natif valide et une sortie processus nulle. Il faut conserver le JSON original même en cas d’échec. Après ce premier succès seulement, le parcours `eval:quote` peut être lancé pour qualifier navigateur, mémoire et vérification par le second agent.

La voix temps réel, la mémoire sur plusieurs jours, une comparaison entre plusieurs modèles et une comparaison complète avec Grok Bot restent des campagnes distinctes. **I03 n’est pas déclaré validé tant que la première preuve réussie d’un véritable modèle manque.**

## 6. Échantillon visuel conservé

Ces captures proviennent des composants réels avec des données de test. Elles ne représentent ni la production ni une mission d’un modèle réel.

- [SMTP à 360 px](runs/2026-12-07/i03/screens/settings-smtp-360-light.png)
- [Conversation mobile à 390 px](runs/2026-12-07/i03/screens/chat-mobile-390-dark.png)
- [Tableau de consommation après défilement](runs/2026-12-07/i03/screens/usage-keys-360-fr-light-end.png)
