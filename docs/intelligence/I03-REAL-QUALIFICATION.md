# I03 — Real Intelligence Qualification : bilan technique et tentative réelle

## Point de suivi

Ce document conserve le bilan des versions `a3fd0f1` et `74dee6c`. La [suite du 8 décembre](I03-REPORT-RECEPTION.md) décrit les corrections d’import, le vérificateur hors ligne et l’intégration des reprises d’interface au commit `63575ce`.

## Résultat établi

La PR nº 54 a été réconciliée avec `main` au commit **a3fd0f1cba69411f7534fbce0a786b098eea038d**. GitHub a confirmé `mergeable: true` après la mise à jour. La PR reste en brouillon, sans fusion dans `main` ni déploiement.

La tête de travail à l’issue de cette phase était **74dee6c7c460bcf14c7d8b6e4f5402ca4b0c85c9**. Ce commit ultérieur ne modifie que la fixture du test FreeLLMAPI ; le code applicatif est identique à `a3fd0f1`. Les preuves et résultats ci-dessous sont rattachés à leur version effective.

Les trois campagnes finales de CI sur `74dee6c` ont réussi : CI de la PR, CI push et recette Android de la PR. Ces validations automatisées établissent les résultats techniques décrits ci-dessous ; **la première mission réussie par un modèle réellement connecté reste à obtenir**.

Une nouvelle tentative d’exécution réelle a été lancée pendant cette intervention, depuis la version propre `a3fd0f1`, avec `codex:gpt-6.2-sol`. **Elle a échoué avant toute réponse du modèle et avant toute action d’outil observée**, avec le diagnostic natif `permission_denied`. Ce résultat qualifie un blocage d’accès au moteur ; il ne mesure pas le niveau d’intelligence du modèle.

- [PR nº 54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54)
- [Commit du rapprochement et de la tentative réelle](https://github.com/smokersklubs-dot/grok-sklubs/commit/a3fd0f1cba69411f7534fbce0a786b098eea038d)
- [Correctif ultérieur de la fixture FreeLLMAPI](https://github.com/smokersklubs-dot/grok-sklubs/commit/74dee6c7c460bcf14c7d8b6e4f5402ca4b0c85c9)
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

## 3. Validation du code et traçabilité des versions

### 3.1. Contrôles locaux du rapprochement `a3fd0f1`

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

### 3.2. Campagne complète de `a3fd0f1` : un échec de fixture identifié

La [CI de PR nº 54 sur `a3fd0f1`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573) est terminée **en échec à cause d’un seul test serveur**. Il ne faut pas présenter cette campagne comme entièrement réussie. Les résultats des groupes effectivement exécutés sont conservés dans le [relevé CI de cette version](runs/2026-12-07/i03/checks/i03-ci-a3fd-summary.json).

| Contrôle CI sur `a3fd0f1` | Résultat observé |
| --- | --- |
| Qualification | **29 réussis, 0 échec, 0 ignoré** : 10 parcours, 1 tableau de bord et 18 tests UI |
| Laboratoire hors ligne | **56 réussis** |
| Tests web | **309 réussis, 0 échec, 0 annulé, 0 ignoré** |
| Contrôles de release | **7 réussis** |
| Premier groupe serveur, hors Studio | **2 335 tests : 2 334 réussis, 1 échec, 0 annulé, 0 ignoré** |
| Groupe Studio, exécuté séparément | **4 réussis, 0 échec, 0 annulé, 0 ignoré** |
| Mobile | **26 suites Jest, 136 tests et 15 contrôles Node réussis** |
| Accessibilité de la galerie | **168 pages contrôlées à 390 px**, aucun problème détecté par ce contrôle |
| Responsive | **672 configurations réussies**, 168 scénarios × 4 largeurs : 360, 390, 768 et 1 440 px |
| Android | **4 parcours et 8 contrôles réussis** ; publication de release ignorée |

Le [job serveur](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/job/147020957692) a exécuté le groupe Studio malgré l’échec du premier groupe. Ses quatre tests ont terminé en environ 88,5 secondes. Les exports contrôlés sont YouTube 1 920 × 1 080 et TikTok 1 080 × 1 920, chacun à 30 images/s pour 7,87 secondes ; l’audio mesuré est de −14,01 LUFS et −1,55 dBTP. Cette campagne conserve les limites et assertions prévues, sans annulation du fichier Studio.

Le [job qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/job/147020047691), les [preuves de qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/artifacts/16110690158) et les [captures responsive](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277573/artifacts/16109034978) se rapportent à cette version. La [recette Android](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47931277511) utilise le modèle de démonstration et l’application en portrait ; elle ne valide ni un modèle réel ni le mode paysage. Aucun APK n’a été publié en release.

### 3.3. Correctif de test `74dee6c` et campagnes finales réussies

L’échec provenait de `server/test/freellmapi.test.ts` : le faux fournisseur renvoyait `application/json` malgré la demande `stream: true`. Le transport strict refusait correctement cette réponse. La fixture ne vérifiait pas non plus qu’une réponse utile avait réellement été analysée.

Le commit [74dee6c7c460bcf14c7d8b6e4f5402ca4b0c85c9](https://github.com/smokersklubs-dot/grok-sklubs/commit/74dee6c7c460bcf14c7d8b6e4f5402ca4b0c85c9) modifie **uniquement ce fichier de test** : il renvoie un vrai flux SSE simulé et exige `stream: true`, le texte `ok` et les compteurs attendus de la fixture, **3 tokens en entrée et 1 en sortie**. Les contrôles de routage, d’authentification, de redirection et de coût restent présents. Aucun code applicatif, aucun transport de production ni aucun seuil de validation n’a été assoupli.

| Vérification locale du correctif | Résultat conservé |
| --- | --- |
| [Reproduction avant correction](runs/2026-12-07/i03/checks/i03-freellmapi-before.log) | **2 tests : 1 réussi, 1 échec** avec refus de la réponse JSON |
| [Contrôles ciblés après correction](runs/2026-12-07/i03/checks/i03-provider-fixtures-after.log) | **22 réussis, 0 échec, 0 ignoré** |

La [CI de la PR sur `74dee6c`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721), sa [campagne push](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935401667) et la [recette Android de la PR](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410736) sont toutes terminées avec la conclusion **`success`**. Le [relevé terminal de cette version](runs/2026-12-07/i03/checks/i03-ci-74-summary.json), arrêté le 7 décembre 2026 à 23 h 56 min 23 s, heure de Paris, conserve les sources, résultats et empreintes des artefacts.

| Contrôle CI sur `74dee6c` | Résultat final vérifié |
| --- | --- |
| [Qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/job/147034612861) | **29 réussis, 0 échec, 0 ignoré** : 10 parcours, 1 tableau de bord et 18 tests UI |
| Laboratoire hors ligne | **56 réussis** |
| Tests web | **309 réussis, 0 échec, 0 annulé, 0 ignoré** |
| Contrôles de release | **7 réussis** |
| [Groupe serveur ordinaire](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/job/147035532626), hors Studio | **2 335 réussis sur 2 335, 0 échec, 0 annulé, 0 ignoré** |
| Groupe Studio, exécuté séparément | **4 réussis, 0 échec, 0 annulé, 0 ignoré** ; deux exports vidéo et leur audio conformes aux assertions |
| [Mobile](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/job/147035532588) | **26 suites Jest, 136 tests et 15 contrôles Node réussis** |
| [Accessibilité](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/job/147035532560) | **168 pages contrôlées à 390 px**, aucun problème détecté par ce contrôle |
| Responsive | **672 configurations réussies**, 168 scénarios × 4 largeurs : 360, 390, 768 et 1 440 px |
| [Android](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410736/job/147037715585) | **4 parcours et 8 contrôles réussis** ; modèle de démonstration, application en portrait |

Les quatre parcours Android sont l’ouverture, la connexion, la discussion et le cycle de vie. L’[ancien lancement Android push](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935401634), doublon remplacé par la recette de PR réussie, a été annulé. Le job de publication de release a été ignoré ; aucun APK n’a été publié en release et aucun déploiement n’a été effectué. Les résultats d’accessibilité et de responsive portent sur les pages, largeurs et assertions testées ; ils ne prouvent pas l’absence de tout défaut d’affichage ou de bouton.

Les [preuves de qualification](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/artifacts/16111457383), les [captures responsive](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410721/artifacts/16114165335), les [captures Android](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410736/artifacts/16113291838) et l’[APK de test](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47935410736/artifacts/16111854840) sont rattachés à `74dee6c`. Leurs empreintes SHA-256 et tailles figurent dans le relevé terminal.

Au dernier contrôle des check-runs, le 7 décembre 2026 à 23 h 57 min 19 s, heure de Paris, les **12 contrôles étaient terminés : 9 réussis, 1 job de release ignoré et 2 contrôles annulés du doublon Android push**. Aucun contrôle n’était en file ni actif. L’ancien endpoint de statut renvoyait `pending` avec `statuses: []` ; cette réponse ne correspondait pas à un job encore en attente. La PR restait en brouillon, non fusionnée, avec `mergeable: true` et `mergeable_state: unstable`.

La tentative native décrite ci-dessous et ses empreintes restent rattachées à **`a3fd0f1`**. Le changement de fixture ultérieur ne transforme pas cette tentative en nouvelle exécution et ne constitue pas une preuve supplémentaire d’inférence.

## 4. Tentative réelle d’appel au moteur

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

## 5. Réception attendue du rapport Claude sur GitHub

L’utilisateur a confirmé qu’il déposera le JSON de qualification Claude dans GitHub. Au point de contrôle de cette préparation, **aucun lien ni fichier n’a encore été reçu**. Cette annonce ne confirme ni le lancement de la mission ni sa réussite. La prochaine action est de lire le rapport original déposé, d’en vérifier l’intégrité et le commit source, puis d’examiner les preuves de mission.

Le [guide Claude](CLAUDE-FIRST-RUN.md) reste disponible pour préparer une copie distincte et lancer `file-create` avec les plafonds prévus depuis un terminal normal du PC où `claude` répond déjà. Une session Claude Code peut préparer ce travail, mais il ne faut pas retirer une protection d’imbrication pour lancer le CLI depuis lui-même.

Une réussite exige simultanément la lecture indépendante du contenu `INV-042` dans le fichier, les reçus d’outils autorisés, les contrôles de mission réussis, un terminal natif valide et une sortie processus nulle. Il faut conserver le JSON original même en cas d’échec. Après ce premier succès seulement, le parcours `eval:quote` peut être lancé pour qualifier navigateur, mémoire et vérification par le second agent.

La voix temps réel, la mémoire sur plusieurs jours, une comparaison entre plusieurs modèles et une comparaison complète avec Grok Bot restent des campagnes distinctes. **I03 n’est pas déclaré validé tant que la première preuve réussie d’un véritable modèle manque.**

## 6. Échantillon visuel conservé

Ces captures proviennent des composants réels avec des données de test. Elles ne représentent ni la production ni une mission d’un modèle réel.

- [SMTP à 360 px](runs/2026-12-07/i03/screens/settings-smtp-360-light.png)
- [Conversation mobile à 390 px](runs/2026-12-07/i03/screens/chat-mobile-390-dark.png)
- [Tableau de consommation après défilement](runs/2026-12-07/i03/screens/usage-keys-360-fr-light-end.png)
