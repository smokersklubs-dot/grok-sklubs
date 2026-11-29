# Validation de l’extension Grok, React et archives

Date : **29 novembre 2026**. Base : `696f1468bcb64ea40ca56fef1fa35325095c7d47`. Les résultats ci-dessous concernent les changements de cette branche dans l’environnement de développement ; ils ne certifient pas le serveur de production.

## Résultats constatés

| Contrôle | Résultat | Portée |
|---|---|---|
| TypeScript serveur et web | Réussi | Types du code applicatif |
| Build serveur et web | Réussi | Compilation des deux workspaces |
| Régression serveur ciblée | **139 réussis, 0 échec, 1 ignoré** | 140 tests dans 21 fichiers, dont les nouvelles fonctions et leurs intégrations proches |
| Tests web après build | **122 réussis, 0 échec, 7 ignorés** | 129 tests, dont les quatre helpers du nouvel éditeur et les deux contrôles des bundles construits |
| Internationalisation | **19 réussis** | Contrôles des langues ; couverture FR/EN complète selon le contrôleur du dépôt |
| Taille des sources | **2 réussis** | Ratchet existant, sans relèvement des limites |
| Contrastes | **100 paires conformes** | Tokens clair/sombre vérifiés par le script existant |
| Build sans galerie de développement | Réussi | Contrôle du bundle de production |

Le build web conserve un avertissement de taille : le bundle principal dépasse 500 kB après minification. Il ne faut pas interpréter une compilation réussie comme une validation des performances sur téléphone. La réduction du chargement initial reste une amélioration à mesurer.

Le contrôle des chemins de construction a également reçu une correction de faux positif : le compte d’exécution générique `agent` correspond au mot ordinaire utilisé partout par le produit. Ce mot seul n’est plus assimilé à une fuite d’identité. Les chemins complets tels que `/home/agent/...` restent détectés, de même que les identifiants personnels rares ; des assertions couvrent ces deux cas.

Les résultats locaux ne couvrent pas l’intégralité des fichiers de tests du serveur, l’application mobile ou le compagnon. Les workflows du dépôt restent les contrôles d’intégration à exécuter sur la branche avant fusion.

## Régression serveur exécutée

Depuis `server/` :

```sh
node --import tsx --test --test-concurrency=4 --test-timeout=120000 \
  test/xai-responses.test.ts \
  test/xai-provider-accounts.test.ts \
  test/xai-image-default.test.ts \
  test/xai-billing-media.test.ts \
  test/dsbot-websearch.test.ts \
  test/free-plan-own-keys.test.ts \
  test/react-artifact-compiler.test.ts \
  test/react-artifacts.test.ts \
  test/react-artifact-browser.test.ts \
  test/portable-import.test.ts \
  test/pages-artifacts.test.ts \
  test/page-comment.test.ts \
  test/migrations.test.ts \
  test/security-review.test.ts \
  test/memory-guard.test.ts \
  test/memory-context.test.ts \
  test/memory-fixes.test.ts \
  test/media-tools.test.ts \
  test/media-open-gen.test.ts \
  test/research-reports.test.ts \
  test/research-reliable.test.ts
```

`node --import tsx` évite le mécanisme IPC du lanceur `tsx --test`, indisponible dans cet environnement. Cela charge le même code TypeScript et le même lanceur de tests Node. Le script de test habituel du dépôt n’a pas été modifié pour masquer ce problème d’environnement.

### Preuves apportées par les nouveaux tests

**xAI :** paramètres Responses, formats d’entrée, images, appels de fonctions, SSE fragmenté et UTF-8, citations, coût déclaré, contexte opaque isolé, erreurs et annulation. Tests d’intégration de comptes, clés chiffrées, rotation, payeur personnel, blocage du budget opérateur. Génération d’images : modèle par défaut et priorité de configuration. Recherche X : budget avant transport, jeton personnel conservé, coût xAI enregistré une fois, réponse incomplète, absence de faux coût nul. Médias : configuration explicite et refus avant réseau d’une adresse régionale incompatible.

**React :** véritable compilation esbuild de TSX, composants, CSS et JSON ; imports interdits ; limites ; séquences de script dans une chaîne ; absence d’exécution des sources côté serveur ; diagnostics ; annulation ; contrôle propriétaire ; accès aux versions ; compilation refusée sans modification ; conflit ; deux éditions simultanées ; restauration ; export ; petit projet compatible avec les quotas gratuits existants.

**Archives :** rôles et branches, données non textuelles signalées, masquage de secrets de test, sélection atomique, déduplication, répétition idempotente, chiffrement, expiration, accès croisés, suppression, consultation sur demande du propriétaire et absence d’activation de souvenirs ou tâches. Le middleware HTTP est exercé avec un flux supérieur à 1 Mio et un flux trop volumineux sans `Content-Length`.

Les transports des fournisseurs sont simulés. Les tests d’archives utilisent des données synthétiques ; aucun historique privé ne figure dans le dépôt.

## Navigateur : limite observée, sans résultat inventé

L’environnement fournit la bibliothèque Playwright, mais pas les exécutables Chromium attendus. Le lanceur `/usr/bin/chromium` pointe aussi vers un binaire absent. La tentative d’installation depuis le CDN Playwright a échoué avec une page d’indisponibilité du site.

Une exécution supplémentaire des tests de pages a donné **26 réussites et un échec d’environnement** dans le test existant WebGL de `pages-l157.test.ts`, précisément au lancement du navigateur absent. Cette erreur n’a pas été transformée en succès ni corrigée par un affaiblissement du test existant.

Le nouveau `react-artifact-browser.test.ts` est donc **ignoré localement avec une raison explicite**. Il est préparé pour la CI, qui installe Chromium. Il doit cliquer sur un compteur React compilé, vérifier le CSS et constater que le cadre ne peut pas lire les cookies du parent, son DOM ou effectuer une requête extérieure interdite.

Ce scénario porte sur l’aperçu réel et sa CSP. La recette des clics dans l’éditeur React et le panneau d’import, la navigation mobile, les erreurs visibles et les brouillons demeure un contrôle distinct. Les tests des helpers ne prouvent pas à eux seuls ces interactions.

## Contrôles avant production

1. Faire réussir les workflows sur le commit proposé, avec navigateur et infrastructure requise. Examiner explicitement les tests ignorés.
2. Sauvegarder une base représentative et sa clé de données. Appliquer la migration additive `029-portable-archives` sur une copie puis relire les comptes, fichiers, archives et versions.
3. Faire un essai réel avec une clé xAI autorisée et un budget limité : réponse, outil, recherche, arrêt, erreur de clé et coût réconcilié avec la console du fournisseur.
4. Exercer dans deux sessions les droits et conflits d’artefacts ; dans deux comptes les archives privées et un bot partagé.
5. Choisir un petit export personnel et vérifier l’aperçu avant import. Vérifier les pièces jointes exclues et les rôles des messages.
6. Exercer les scénarios matériels ou externes nécessaires : ordinateur Linux, reprise, connecteurs, mobile et voix. La présence de leur code ne remplace pas ces essais.

Le retour applicatif à l’ancienne version peut conserver la nouvelle table inutilisée ; ne pas supprimer les archives pour simplifier un retour. Restaurer une base exige également la bonne clé de données. Aucun déploiement ni aucune migration sur une base client n’a été réalisé pendant cette validation.

