# ART-15 — Qualification de l'atelier Artifacts

État au 16 décembre 2026, sur la branche `claude/art15-acceptance` tirée de `main` (`31533f49`).
Dans `main` à cette date : ART-01 à ART-07, ART-08 (#276) et ART-10 (#277).
**Pas encore dans `main`** : ART-09 (#288), ART-12 (#287), ART-13 (#289) et ART-14 (#292). Ce document ne les compte pas.

Légende des statuts :
- **prouvé par test automatique** : un test du dépôt le vérifie, et il a été exécuté et réussi pour ce document. Ce n'est pas une réception commerciale.
- **codé, non qualifié sur appareil réel** : le code existe et a des tests unitaires, mais le parcours n'a pas été vérifié sur un vrai appareil, avec un vrai modèle ou un vrai connecteur.
- **partiel** : une partie seulement de la demande existe.
- **non fait** : rien dans `main`.

## Le scénario « devis packaging », rejoué automatiquement

Test : `server/test/art15-acceptance-quotes.test.ts`. Données fictives uniquement.
Le modèle est **scripté** : aucun appel payant, aucun réseau.
Le test passe par les vraies routes, le vrai moteur (`POST /api/bots/:id/messages`) et le vrai fichier SQLite.
Les phases tournent dans **deux processus séparés** qui utilisent le même dossier de données temporaire. C'est un vrai redémarrage.

| Étape | Ce qui est vérifié |
|---|---|
| 1. Génération depuis le chat | Le propriétaire envoie un message ordinaire. Le moteur propose `artifact_create` au modèle, et le modèle l'appelle avec une mini-application de devis qui utilise `window.sklubot.records`. L'application est enregistrée telle quelle, avec une seule version. |
| 2. Données | 3 clients et 4 devis sont créés par les routes `records/personal`. Le coût, le transport, la marge et le prix sont calculés dans le test. |
| 3. Redémarrage | Dans le second processus, tous les enregistrements sont retrouvés à l'identique. |
| 4. Modification depuis le chat | Un second message est envoyé. Le modèle retrouve le nom de l'application dans l'historique relu après le redémarrage, puis appelle `artifact_update`. Une 2ᵉ version existe et les données ne changent pas. |
| 5. Partage | Un second compte ne peut pas être invité tant qu'il n'est pas dans l'espace de travail. Une fois membre : en **lecteur**, il lit les données partagées, ne peut pas les écrire et ne voit pas les devis personnels du propriétaire ; en **éditeur**, il modifie une donnée partagée. |
| 6. Révocation | L'invité reçoit 404 sur toutes les routes de l'application. Sa liste d'invitations est vide. |
| 7. Restauration | La version 1 est restaurée, et la restauration crée une 3ᵉ version. Les données personnelles et partagées sont intactes. |
| 8. Export | L'export est exactement le code de la version 1. Il ne contient aucun nom de client, aucun prix et aucune donnée partagée. |
| Isolation, à chaque étape | Un compte étranger reçoit 404 sur toutes les routes : enregistrements, données, collaboration, versions, restauration, export et message au bot du propriétaire. |

Le test a été contrôlé pour ne pas réussir à vide. Chacune de ces modifications volontaires le fait échouer :
- une modification que le modèle n'arrive pas à appliquer ;
- une valeur enregistrée glissée dans le code ;
- la révocation supprimée ;
- un invité traité comme un étranger ;
- un second processus lancé sur un autre dossier de données.

**Ce que ce test ne prouve pas** :
- le jugement d'un vrai modèle (il est scripté) ;
- l'affichage dans un navigateur ou sur un téléphone ;
- l'interface de l'Atelier ;
- l'export autonome avec son runtime (ART-14 n'est pas dans `main`).

## Exigences ART-01 à ART-15

Le dépôt ne donne pas l'intitulé exact de chaque exigence ART-05 à ART-07 du mandat. Elles sont regroupées comme dans `docs/artifacts/FEATURE-PARITY.md` (commit `d2f91876`, « ART-01 à ART-07 »).

| Exigence | Statut | Preuve ou manque |
|---|---|---|
| ART-01 — Créations du chat, versions et réouverture | prouvé par test automatique | `server/test/artifact-history.test.ts`, `pages-artifacts.test.ts`, `artifacts-p0.test.ts` (Chromium headless), `art15-acceptance-quotes.test.ts` |
| ART-02 — Catalogue « Créations » | prouvé par test automatique | `server/test/creation-catalogue.test.ts` ; `artifact-sdk-browser.test.ts` (Chromium, voir la remarque plus bas) |
| ART-03 — Données d'une application : persistance, redémarrage, restauration, export | prouvé par test automatique | `artifact-data-store.test.ts`, `artifact-restart-quotes.test.ts`, `artifact-restore-keeps-data.test.ts`, `art15-acceptance-quotes.test.ts` |
| ART-04 — Demandes au bot depuis une application (`ask` / `connect` MCP) | prouvé par test automatique ; **non qualifié avec un vrai modèle et un vrai connecteur** | `artifact-workshop-connect-e2e.test.ts` (serveur MCP local et modèle scripté), `artifact-actions.test.ts` |
| ART-05 à ART-07 — Collaboration (lecteur, contributeur, éditeur, propositions, copie), interface `window.sklubot`, aperçu mobile | serveur et navigateur : prouvés par test automatique ; mobile : **codé, non qualifié sur appareil réel** | `artifact-collaboration.test.ts`, `artifact-sdk-browser.test.ts`, `art15-acceptance-quotes.test.ts` ; mobile : `mobile/__tests__/artifactSheet.test.ts` et `artifacts.test.ts` (non exécutés ici : dépendances mobiles absentes de cet environnement) |
| Étanchéité du code d'une application | prouvé par test automatique | `artifacts-security.test.ts`, `artifact-sandbox-browser.test.ts` (Chromium headless) |
| ART-08 — Installer une création comme application sur l'ordinateur | **codé, non qualifié sur appareil réel** | `companion/test/unit/installed-apps.test.js` (7 tests réussis ici). Aucune installation réelle sous Windows, macOS ou Linux n'a été faite pour ce document. |
| ART-09 — Accès système (fichiers, presse-papiers, notifications) | **non fait** dans `main` | PR #288 non fusionnée |
| ART-10 — Enregistrements structurés | prouvé par test automatique | `artifact-records.test.ts`, `art15-acceptance-quotes.test.ts` |
| ART-11 — Mises à jour | **partiel** | Prouvés : une modification crée une nouvelle version, et restaurer le code garde les données (`artifact-restore-keeps-data.test.ts`, `art15-acceptance-quotes.test.ts`). Codé, non qualifié sur appareil : une application installée ouvre toujours la dernière version. Il n'y a pas de lot « mises à jour » complet. |
| ART-12 — Gestionnaire d'applications | **partiel** | Dans `main` : le menu Sklubot › Applications et l'état d'installation de chaque création (ART-08). L'écran de gestion complet (PR #287) n'est pas fusionné. |
| ART-13 — Collaboration en temps réel, hors ligne, IA sur mobile | **non fait** dans `main` | PR #289 non fusionnée |
| ART-14 — Galerie, partage public, applications autonomes | **non fait** dans `main` | PR #292 non fusionnée. L'export actuel contient le code seul, sans runtime autonome. |
| ART-15 — Qualification complète | **partiel** | Le scénario automatique ci-dessus est fait. Les qualifications réelles restent à faire par le propriétaire (liste ci-dessous). |

## Commandes exécutées pour ce document

Elles ont été lancées dans `server/`, sur la branche `claude/art15-acceptance`.

| Commande | Résultat |
|---|---|
| `npx tsx --test --test-timeout=200000 test/art15-acceptance-quotes.test.ts`, lancé 3 fois | 1/1 réussi à chaque fois (5 à 6 s) |
| `test/test-data-guard.test.ts` et `test/languages.test.ts` | 9/9 réussis |
| 15 fichiers de tests Artifacts serveur, cités ci-dessus | 62 réussis, 0 échec, 2 ignorés faute de Chromium complet. Avec `ARTIFACT_TEST_CHROMIUM` pointant vers un Chromium installé, `artifact-sdk-browser.test.ts` donne 3/3 réussis. |
| `npm run typecheck` et `npm run check:size` (racine) | réussis |
| `companion` : `node --test test/unit/installed-apps.test.js` | 7/7 réussis |

Remarque : il a fallu installer le Chromium headless de Playwright (`npx playwright install chromium-headless-shell`). Sans lui, `artifacts-p0.test.ts` et `artifact-sandbox-browser.test.ts` échouent ici au lancement du navigateur, pas sur une assertion.

## Ce que seul le propriétaire peut qualifier

- **Appareils réels** : installation et ouverture d'une application sur un vrai Windows et un vrai macOS (ART-08, ART-12), aperçu et usage sur un vrai iPhone et un vrai Android (ART-05 à ART-07, ART-13).
- **Un vrai modèle d'IA, avec ses clés** : qu'il crée et modifie correctement l'application de devis à partir d'une demande en langage naturel. Ici, le modèle est scripté.
- **Un vrai connecteur MCP, avec ses clés** : le parcours `connect` sur un service réel (ART-04).
- **La préproduction Coolify** : le scénario complet sur l'instance de préproduction, avec deux vrais comptes, la sauvegarde et la restauration. Cette instance est utilisée par une autre session.
- **La réception commerciale** : une CI verte et ce test ne la remplacent pas.
