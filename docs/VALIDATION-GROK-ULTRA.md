# Validation de l’extension Grok, React et archives

Date : **29 novembre 2026**. Base : `696f1468bcb64ea40ca56fef1fa35325095c7d47`. Les résultats ci-dessous concernent les changements de cette branche dans l’environnement de développement et dans la CI identifiée ; ils ne certifient pas le serveur de production.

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

Les résultats locaux ne couvrent pas l’intégralité des fichiers de tests du serveur, l’application mobile ou le compagnon. Les contrôles d’intégration GitHub sont distingués ci-dessous.

## Vérification complémentaire sur GitHub

La [première exécution CI](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/46314710677) porte sur le commit `247181444cf6ab946321761518b64614eb930431`. Elle installe Chromium, construit l’image des ordinateurs Linux et prépare les outils de sauvegarde/restauration.

- Types, contrôles de design, build web, bundle, installation du navigateur et construction des images : réussis.
- Mobile : **101 tests applicatifs et 15 contrôles complémentaires réussis**, avec vérification TypeScript.
- Suite serveur complète : **1 837 tests, 1 826 réussis, 9 échecs et 2 ignorés** à cette première passe. Ce résultat initial n’est pas présenté comme un succès global.
- L’aperçu React compilé, son interaction, son CSS et son isolation ont **réussi dans Chromium**.

Huit échecs provenaient du générateur d’URL de `isolation.test.ts`, qui ne connaissait pas les paramètres des nouvelles routes d’import. Le montage crée désormais de vrais aperçus et archives pour les deux bots du propriétaire ; les essais d’un autre compte et d’un membre utilisent leurs identifiants réels. Une relecture finale vérifie que les ressources n’ont pas été supprimées ou altérées. **Les 42 tests normal/hébergé passent localement après correction**, sans exception d’accès ajoutée.

Le dernier échec a révélé une limite préexistante du masquage OCR des fenêtres : Tesseract peut fragmenter une clé en plusieurs mots sur une même ligne. Ce mécanisme a été reproduit avec le vrai Tesseract et du texte synthétique ; le TSV du premier runner n’étant pas conservé, sa segmentation exacte n’est pas connue. Le correctif reconnaît les fragments voisins d’une même ligne, sans traverser pages, lignes ou colonnes ni masquer les mots ordinaires voisins. **Six tests ciblés passent ; le septième, qui exige Docker, reste ignoré localement.** Une reproduction avec Tesseract à six tailles de police masque les deux secrets dans les six cas. Le test sur ordinateur Linux conserve l’exigence de masquer le mot de passe et la clé ; sa confirmation appartient à la prochaine CI.

Les deux tests serveur ignorés concernent la lecture d’un MP4 par `ffprobe` absent de ce runner et le parcours AT-SPI nécessitant l’image explicitement désignée par `SKLUBOT_A11Y_IMAGE`. Le test de l’artefact React n’en fait pas partie. Les tests web sont lancés avant l’installation de Playwright dans ce workflow ; leurs scénarios navigateur restent donc un contrôle distinct.

L’état du dernier commit et les exécutions suivantes sont consultables dans les [vérifications de la PR n° 10](https://github.com/smokersklubs-dot/grok-sklubs/pull/10/checks). Une réussite antérieure ne remplace pas la vérification du commit proposé à la fusion.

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

## Navigateur : limite locale et résultat CI

L’environnement fournit la bibliothèque Playwright, mais pas les exécutables Chromium attendus. Le lanceur `/usr/bin/chromium` pointe aussi vers un binaire absent. La tentative d’installation depuis le CDN Playwright a échoué avec une page d’indisponibilité du site.

Une exécution supplémentaire des tests de pages a donné **26 réussites et un échec d’environnement** dans le test existant WebGL de `pages-l157.test.ts`, précisément au lancement du navigateur absent. Cette erreur n’a pas été transformée en succès ni corrigée par un affaiblissement du test existant.

Le nouveau `react-artifact-browser.test.ts` est donc **ignoré localement avec une raison explicite**, puis **réussi dans la CI avec Chromium**. Il clique sur un compteur React compilé, vérifie le CSS et constate que le cadre ne peut pas lire les cookies du parent, son DOM ou effectuer une requête extérieure interdite.

Ce scénario porte sur l’aperçu réel et sa CSP. La recette des clics dans l’éditeur React et le panneau d’import, la navigation mobile, les erreurs visibles et les brouillons demeure un contrôle distinct. Les tests des helpers ne prouvent pas à eux seuls ces interactions.

## Contrôles avant production

1. Faire réussir les workflows sur le commit proposé, avec navigateur et infrastructure requise. Examiner explicitement les tests ignorés.
2. Sauvegarder une base représentative et sa clé de données. Appliquer la migration additive `029-portable-archives` sur une copie puis relire les comptes, fichiers, archives et versions.
3. Faire un essai réel avec une clé xAI autorisée et un budget limité : réponse, outil, recherche, arrêt, erreur de clé et coût réconcilié avec la console du fournisseur.
4. Exercer dans deux sessions les droits et conflits d’artefacts ; dans deux comptes les archives privées et un bot partagé.
5. Choisir un petit export personnel et vérifier l’aperçu avant import. Vérifier les pièces jointes exclues et les rôles des messages.
6. Exercer les scénarios matériels ou externes nécessaires : ordinateur Linux, reprise, connecteurs, mobile et voix. La présence de leur code ne remplace pas ces essais.

Le retour applicatif à l’ancienne version peut conserver la nouvelle table inutilisée ; ne pas supprimer les archives pour simplifier un retour. Restaurer une base exige également la bonne clé de données. Aucun déploiement ni aucune migration sur une base client n’a été réalisé pendant cette validation.

