# Validation — qualification locale et parcours du devis

Relevé du 7 décembre 2026 pour la suite de la PR #54. Les résultats d'exécution disponibles et leurs limites sont détaillés dans le [mode d'emploi de qualification](LOCAL-QUALIFICATION.md).

## Exécution avec connexion réelle

Trois invocations limitées de `codex:gpt-6.2-sol` ont été lancées via le transport de production de SKLUBOT, `engineAsk` et le nouvel hôte local. Elles ont produit trois rapports JSON complets, conservés dans [runs/2026-12-07](runs/2026-12-07/).

**Bilan : aucune réponse de modèle obtenue, aucun outil de mission exécuté, aucune mission réussie.** Le diagnostic le plus précis est `permission_denied` au niveau du service local (`daemon`). Les journaux et l'état SQLite temporaires ont été placés dans le dossier du test sans modifier les permissions ni l'authentification existantes. Le refus reste présent.

La durée des trois invocations est respectivement 7,220 s, 6,441 s et 4,461 s. Les compteurs de tokens et les coûts sont inconnus. Ces nombres décrivent un démarrage en échec, pas la vitesse de raisonnement du modèle. La présence d'un CLI connecté ne suffit pas à affirmer qu'une inférence a été exécutée.

Les rapports ont été produits sur un arbre de travail modifié ; leurs empreintes de sources sont conservées. Aucune campagne Grok, Claude, modèle local, voix ou comparaison avec Grok Bot n'a été exécutée.

## Contrôles locaux

La suite ciblée suivante couvre les missions, les transports, les hôtes CLI simulés, les annulations et le contrôle de fin :

```sh
node --import tsx --test --test-timeout=120000 \
  scripts/intelligence/*.test.mjs \
  server/test/evaluation-production.test.ts \
  server/test/evaluation-transports.test.ts \
  server/test/evaluation-usage.test.ts \
  server/test/evaluation-single-attempt.test.ts \
  server/test/evaluation-engine.test.ts \
  server/test/evaluation-local-host.test.ts \
  server/test/llm-output-limit.test.ts \
  server/test/loop-plus.test.ts \
  server/test/turn-control.test.ts \
  server/test/eval-baseline.test.ts
```

Après intégration du `main` courant et réconciliation du contrôle de fin, cette suite a réussi **165 tests, sans échec, annulation ni test ignoré**. Elle inclut les régressions qui conservent la consommation native connue lorsqu'une réponse JSON est invalide, sans réutiliser les compteurs d'une invocation précédente ou d'un autre bot.

La fusion des changements de `main` avait fait réapparaître quatre échecs du contrôle de fin proposé par la PR #54. La branche rétablit sa vérification indépendante, tout en conservant les nouveaux détecteurs multilingues I02. Une URL accessible nécessite un verdict indépendant ; un vérificateur indisponible ou une URL non vérifiable produit `blocked`. Cette proposition peut ajouter un appel de vérification et une notice visible à certaines routines. Les tests existants n'ont pas été affaiblis. La référence hors ligne I02 reste à 362/368 scénarios, avec ses seuils mesurés conservés ; ce sont des scénarios de code, pas des évaluations de modèles réels.

Les trois tests du parcours qui ne nécessitent pas Chromium ont également réussi :

- Les vrais gestionnaires `memory_save` et `memory_search` enregistrent et retrouvent un souvenir ; une connexion SQLite indépendante confirme sa persistance, et le bot vérificateur n'accède pas au souvenir du travailleur.
- Un parcours déjà annulé ne lance ni navigateur ni modèle ; un navigateur absent produit un échec explicite.
- Les conditions de propriétaire, bots distincts, mémoire initialement vide et rappel sémantique externe désactivé sont vérifiées avant une invocation.

```sh
node --import tsx --test --test-timeout=120000 \
  --test-name-pattern='already cancelled|ownership|production memory handlers' \
  server/test/evaluation-journey.test.ts
```

Les **17 tests du lecteur de rapports** ont réussi : forme et taille des fichiers, agrégats recalculés, valeurs inconnues, diagnostics natifs, preuves de sources, comparaisons de conditions et rejet des données incohérentes. Les trois rapports réels en échec sont acceptés par le lecteur.

Après la dernière intégration de `main` (`f01d34a799f0c3e4ad7ffd0812bc95fd7222a5aa`), les 165 tests ciblés, les 3 tests de mémoire et de garde-fous et les 17 tests du lecteur de rapports ont été relancés avec succès. Les contrôles TypeScript serveur et web, la compilation web, le contrôle du bundle sans galerie de développement, les 2 tests de taille et les 19 contrôles de langues ont également réussi. Les liens, titres et lignes cités de 183 documents ont été vérifiés. Les versions locales sont Node.js 24.22.3, TypeScript 7.0.2 et tsx 4.23.15 ; la CI utilise Node.js 22.

## Validation Chromium obtenue dans la CI

Le poste local ne possède pas le binaire Chromium derrière son lanceur système. Le téléchargement normal par Playwright est refusé avec un HTTP 403. Les tests qui exigent ce navigateur n'ont donc pas été déclarés réussis localement. Le test du tableau de bord est ignoré lorsque la dépendance locale est absente ; `SKLUBOT_REQUIRE_BROWSER=1` transforme cette absence en échec dans la CI.

**Les neuf tests complets du parcours ont ensuite réussi dans Chromium 141.0.7390.37**, dans le [job 146708234680](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47842078246/job/146708234680), au commit `de1aa67f7e99033fe9f851a3c53226fcdcfe5541`. Le navigateur, les appels aux vrais gestionnaires de mémoire et la persistance SQLite sont vérifiés. Les réponses des modèles sont simulées, comme l'indique `mode: mock-integration`. Le [rapport et les preuves](runs/2026-12-07/ci-quote/README.md) sont enregistrés avec leurs empreintes vérifiées.

Le premier test navigateur du tableau de bord a rencontré un sélecteur ambigu : il trouvait à la fois le contrôle et la légende du tableau portant le même texte. Le sélecteur a été précisé sans modifier le composant ni supprimer d'assertion.

**Le job de qualification corrigé a ensuite entièrement réussi** au commit `4bc341c302e8d8c1e6d36d5516649398fba734fc` : [job 146712796727](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47843427510/job/146712796727), neuf tests du parcours plus un test du tableau de bord sur ordinateur et mobile, sans échec ni test ignoré. Les [captures originales du tableau de bord](runs/2026-12-07/dashboard/README.md) sont conservées et montrent le rapport Codex réel en échec. Les autres suites applicatives étaient encore en cours ou en attente après ce passage ; le succès du job de qualification ne signifie pas que toute la CI de livraison est terminée.

Le nouveau job `qualification` :

1. Installe Playwright et Chromium.
2. Exécute les neuf tests d'intégration du devis, avec Chromium et mémoire réels, réponses de modèles simulées et aucun accès API.
3. Vérifie le tableau de bord dans Chromium, sur ordinateur et mobile, en important le premier rapport réel en échec ; contrôle l'accessibilité, l'absence de débordement, les erreurs, les comparaisons et les imports hostiles.
4. Conserve le rapport, les preuves mémoire et les captures dans l'artefact `qualification-evidence`.

Ce rapport de test est explicitement `mock-integration`. Même si ce job réussit, il ne remplace pas une mission menée par un modèle connecté. Les captures du tableau de bord montrent un rapport réel en échec, sans score de modèle inventé.

## CI précédente et état de livraison

La CI complète du commit précédent `7d4a867b77876273d8f0eea980843966f52d9dab` est terminée avec succès : [CI 47833014147](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47833014147) et [Android 47833014165](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47833014165).

Ces succès concernent le commit précédent. La validation des nouveaux fichiers doit être consultée sur la nouvelle tête de la [PR #54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54). La PR reste en brouillon. Aucune fusion dans `main` ni aucun déploiement ne sont effectués par cette livraison.
