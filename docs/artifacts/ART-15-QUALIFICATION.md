# ART-15 — Qualification de l'atelier Artifacts

État au 17 décembre 2026, mis à jour sur `main` (`b490447d`).
Dans `main` : ART-01 à ART-07, ART-08 (#276), ART-09 (#288), ART-10 (#277, sauvegarde #299), ART-11 (#301), ART-12 (#287), ART-13 (synchronisation #289, hors connexion #306), ART-14 (applications autonomes #292, modèles #307, titre de copie traduit #318) et ce scénario ART-15 (#295). Puis ART-11 (contrôle des données gardées #326) et ART-08 (bouton dans le panneau #327).
Sur ce commit : 95 tests serveur Artifacts et les tests web Artifacts réussis, `npm run typecheck`, `check:i18n` et `check:size` réussis.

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
| 8. Export | L'export est exactement le code de la version 1, précédé du moteur hors ligne d'ART-14. Il ne contient aucun nom de client, aucun prix et aucune donnée partagée. |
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
- l'export autonome dans un navigateur (couvert à part par `artifact-standalone-browser.test.ts`, ART-14).

## Exigences ART-01 à ART-15

Le dépôt ne donne pas l'intitulé exact de chaque exigence ART-05 à ART-07 du mandat. Elles sont regroupées comme dans `docs/artifacts/FEATURE-PARITY.md` (commit `d2f91876`, « ART-01 à ART-07 »).

| Exigence | Statut | Preuve ou manque |
|---|---|---|
| ART-01 — Créations du chat, versions et réouverture | prouvé par test automatique | `server/test/artifact-history.test.ts`, `pages-artifacts.test.ts`, `artifacts-p0.test.ts` (Chromium headless), `art15-acceptance-quotes.test.ts` |
| ART-02 — Catalogue « Créations » | prouvé par test automatique | `server/test/creation-catalogue.test.ts` ; `artifact-sdk-browser.test.ts` (Chromium, voir la remarque plus bas) |
| ART-03 — Données d'une application : persistance, redémarrage, restauration, export | prouvé par test automatique | `artifact-data-store.test.ts`, `artifact-restart-quotes.test.ts`, `artifact-restore-keeps-data.test.ts`, `art15-acceptance-quotes.test.ts` |
| ART-04 — Demandes au bot depuis une application (`ask` / `connect` MCP) | prouvé par test automatique ; **qualifié avec un vrai modèle gratuit et un serveur MCP local** ; non qualifié avec un connecteur tiers réel | `artifact-workshop-connect-e2e.test.ts` (serveur MCP local et modèle scripté), `artifact-actions.test.ts` ; essai réel décrit plus bas |
| ART-05 à ART-07 — Collaboration (lecteur, contributeur, éditeur, propositions, copie), interface `window.sklubot`, aperçu mobile | serveur et navigateur : prouvés par test automatique ; mobile : **codé, non qualifié sur appareil réel** | `artifact-collaboration.test.ts`, `artifact-sdk-browser.test.ts`, `art15-acceptance-quotes.test.ts` ; mobile : `mobile/__tests__/artifactSheet.test.ts` et `artifacts.test.ts` exécutés le 17/12/2026 sur `main` (dépendances installées depuis `mobile/package-lock.json`) : 14/14 ; suite mobile complète 206/206 (33 fichiers) et `tsc --noEmit` sans erreur. Ce sont des tests Jest (jest-expo), pas un vrai téléphone. |
| Étanchéité du code d'une application | prouvé par test automatique | `artifacts-security.test.ts`, `artifact-sandbox-browser.test.ts` (Chromium headless) |
| ART-08 — Installer une création comme application sur l'ordinateur | **codé, non qualifié sur appareil réel** | `companion/test/unit/installed-apps.test.js` (7 tests réussis ici). Depuis #327, le bouton « Ouvrir comme application » est aussi dans le panneau de chaque création (vérifié dans Chromium : il ouvre l'application). Aucune installation réelle sous Windows, macOS ou Linux n'a été faite pour ce document ; la marche à suivre est dans `ART-15-ESSAIS-APPAREILS.md`. |
| ART-09 — Accès système (fichiers, presse-papiers, notifications) | prouvé par test automatique (navigateur headless) ; **non qualifié sur appareil réel** | PR #288 fusionnée. `web/scripts/artifact-bridge.test.mjs`, `server/test/artifact-sdk-browser.test.ts` (Chromium réel, chaque appel passe par l'accord de la personne). Le vrai centre de notifications d'un système n'existe pas en headless. Voir `ART-09-CAPACITES-SYSTEME.md`. |
| ART-10 — Enregistrements structurés | prouvé par test automatique | `artifact-records.test.ts`, `art15-acceptance-quotes.test.ts`. Sauvegarde et restauration en fichier depuis « Partage et données » (#299) : `artifact-data-backup.test.ts` et Chromium (1280 et 390 px). Voir `ART-10-DONNEES-STRUCTUREES.md`. |
| ART-11 — Cycle de vie (mises à jour, versions, retour arrière, révocation) | prouvé par test automatique ; migrations **partielles** ; **non qualifié sur appareil réel** | #301 : `artifact-lifecycle.test.ts` (même lien installé après mise à jour et restauration, fenêtres propriétaire et invité à jour, données gardées, restauration périmée refusée, révocation, suppression qui efface les données). Chromium : la fenêtre d'application suit un retour arrière en direct. Pas de migration automatique des données ; une consigne au modèle demande de garder les anciennes données lisibles. Depuis #326, si une mise à jour ne nomme plus une collection qui contient encore des données, le résultat le signale au modèle (rien n'est effacé) : 2 tests de plus dans `artifact-lifecycle.test.ts`. Voir `ART-11-CYCLE-DE-VIE.md`. |
| ART-12 — Gestionnaire d'applications | prouvé par test automatique ; **non qualifié sur appareil réel** | PR #287 fusionnée : section « Créations en application » dans Créations, ouverture en mode application pour un invité. `web/scripts/app-manager.test.mjs`. Voir `ART-12-GESTIONNAIRE-APPLICATIONS.md`. |
| ART-13 — Collaboration en temps réel, hors ligne, IA sur mobile | **partiel** | Synchronisation en direct (#289) : `artifact-live-sync.test.ts`, `artifact-live-sync-browser.test.ts`. Hors connexion pendant l'utilisation (#306) : `web/scripts/artifact-offline.test.mjs` et Chromium (modifications gardées puis envoyées au retour du réseau, conflit signalé sans écrasement). Non faits : ouverture d'une application à froid sans réseau (un prototype a montré qu'il faudrait affaiblir l'isolement de l'application ; le propriétaire a choisi de garder la protection), IA et MCP directement dans l'appli mobile. Voir `ART-13-SYNCHRONISATION.md` et `ART-13-HORS-CONNEXION.md`. |
| ART-14 — Galerie, partage public, applications autonomes | **partiel** | Applications autonomes fusionnées (PR #292) et prouvées par test automatique : `artifact-standalone-export.test.ts` (le moteur hors ligne est présent une seule fois, sans aucune donnée) et `artifact-standalone-browser.test.ts` (vrai Chromium, réseau coupé : les données sont retrouvées après rechargement, `ask`, `connect` et les capacités ART-09 sont refusés avec `unavailable`). Le scénario ci-dessus vérifie que l'export est le code d'origine plus ce moteur. Partage privé : ART-05 à ART-07. Modèles (#307) : une de ses applications, ou une application partagée avec soi, peut servir de point de départ, en copie privée du code sans données (`artifact-template-copy.test.ts`, Chromium). Pas de galerie publique entre comptes. Voir `ART-14-APPLICATIONS-AUTONOMES.md`. |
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

## Essai réel ART-04 avec un vrai modèle

Fait le 16 décembre 2026 avec la clé OpenRouter du propriétaire, enregistrée comme secret de l'environnement (jamais écrite dans le dépôt ni dans un journal). Script temporaire, supprimé après l'essai.

- **Modèle** : `nvidia/nemotron-3.5-lightning:free` (gratuit). Consommation de la clé avant et après : **0**.
- **Serveur** : le vrai serveur Sklubot, lancé localement avec un dossier de données temporaire et des données fictives.
- **Connecteurs** : deux serveurs MCP locaux fictifs, « Notes » (`list_notes`, `delete_note`) et « Mail ». Seul « Notes » est autorisé pour l'application.

| Demande | Résultat observé |
|---|---|
| `ask` (question sur une marge) | Réponse en français, réelle, du modèle. **0 outil** proposé au modèle. |
| `connect("Notes", …)` (lister et résumer les notes) | **2 outils** proposés, ceux de « Notes » seulement. Le modèle a appelé `list_notes` et rien d'autre : pas de `delete_note`, pas de « Mail ». Il a résumé les deux notes fictives. |

Ce que cet essai ne prouve pas : un connecteur tiers réel (Gmail, Drive…), un autre modèle, ou le parcours dans l'interface avec un humain qui approuve. Un premier essai avec `z-ai/glm-5.3:free` a été bloqué par une limite de débit du fournisseur (erreur 429) : il ne compte pas.

## Ce que seul le propriétaire peut qualifier

- **Appareils réels** : installation et ouverture d'une application sur un vrai Windows et un vrai macOS (ART-08, ART-12), aperçu et usage sur un vrai iPhone et un vrai Android (ART-05 à ART-07, ART-13).
- **Un vrai modèle d'IA, avec ses clés** : qu'il crée et modifie correctement l'application de devis à partir d'une demande en langage naturel. Ici, le modèle est scripté.
- **Un vrai connecteur MCP tiers, avec ses clés** : le parcours `connect` sur un service réel (ART-04). Le vrai modèle est fait (voir plus haut), pas le connecteur tiers.
- **La préproduction Coolify** : le scénario complet sur l'instance de préproduction, avec deux vrais comptes, la sauvegarde et la restauration. Cette instance est utilisée par une autre session.
- **La réception commerciale** : une CI verte et ce test ne la remplacent pas.


## Reprise Ollobu — 23 décembre 2026

Base examinée : `008905485a138d7111cf3fa01e96dfee5b302a33` (main). Les PR #276, #277, #287, #288, #289, #292, #295, #299, #301, #306, #307, #318, #326, #327 et #331 sont fusionnées. Elles ne doivent pas être réimplémentées.

Candidat `codex/art08-15-shortcut-safety-20261223` :
- ART-08 : choix d'un nom Windows non occupé, écriture exclusive (y compris si un autre processus a créé le fichier après le choix), aucune suppression d'un fichier non identifié comme raccourci de cette création. Protection du nom réservé Windows, sauvegarde des réglages avec retour arrière en mémoire en cas d'erreur, opérations natives sérialisées. Les fenêtres installées sont fermées lors d'un changement de serveur ; un lien déjà installé sur un autre serveur ne s'ouvre pas sur celui-ci. Le raccourci existant vérifié est conservé à la réinstallation ; pour renommer son fichier, désinstaller puis réinstaller.
- ART-12 : une fenêtre ne réutilise plus une réponse signée chargée pour un autre compte ou jeton en attendant l'autorisation courante.
- ART-15 : un scénario Electron/Xvfb supplémentaire vérifie que la confirmation d'installation ne peut pas écraser un fichier Linux préexistant.

Contrôles exécutés sur les fichiers du candidat copiés depuis GitHub et modifiés localement, Node 24.24 :
- 25 tests unitaires bureau (installed-apps, deep-link, desktop-core), dont les cas de collision, lien étranger et erreur d'écriture sur un vrai système de fichiers temporaire : 25 réussis.
- 24 tests web (artifact-bridge, artifact-offline, app-manager) : 24 réussis.
- `desktop-file-validate` sur un fichier généré par le moteur : code 0.
- Syntaxe JavaScript et transpilation TSX vérifiées ; typecheck strict isolé de appManager.ts réussi.
- Le test navigateur local a été tenté mais le binaire Chromium de l'environnement n'existe pas derrière son lanceur. Ne pas compter cet essai comme réussi. La suite Electron/Xvfb et le typecheck/CI intégraux restent à exécuter sur le candidat dans GitHub Actions. Aucun appel IA payant, aucune donnée réelle, aucune production.

**Gates toujours ouvertes** : installation Windows/macOS/Linux réelle (icône macOS séparée et signatures non livrées), permissions système supplémentaires et contrôle natif par application avec consentement, migrations de données explicites compatibles, IA/MCP native mobile, connecteur tiers réel, galerie publique modérée, recette Coolify isolée et appareils physiques. L'ouverture à froid hors connexion reste désactivée conformément à la décision antérieure de conserver le sandbox. Les téléchargements HTML autonomes restent distincts des exécutables installables signés. Aucun résultat de CI ni de réception physique n'est déclaré sans preuve.

Complément du même candidat : ART-10/11/14 : export des collections nommées `constructor` et `toString` (sans collision avec le prototype), import autonome limité aux deux formats documentés, doublons internes ignorés sans écrasement, quota vérifié avant toute écriture. `server/test/artifact-storage-edge.test.ts` : 3/3 réussis avec Node 24, un vrai fichier SQLite temporaire fermé puis rouvert, révocation réelle de la ligne d'invitation et exécution du JavaScript autonome dans VM avec stockage contrôlé (pas un navigateur physique). En local seul le résolveur d'imports a été adapté `.js` → `.ts` pour Node type-stripping ; le test du dépôt utilise le résolveur tsx existant. Total des contrôles ciblés locaux : 52 réussis. CI à rejouer sur la nouvelle tête.

ART-09 : la sélection de fichiers reste sous double consentement. Avant la deuxième approbation, lecture des octets réels dans un décodeur UTF-8 strict, contrôle de taille et refus des commandes/contrôles invisibles (y compris les octets invalides qu'un File.text() remplaçait silencieusement). Deux tests Node File réels réussis : texte français/chinois, octets malformés, contrôles et taille. Total local 54/54. Les trois nouveaux tests ART-10/11/14 échouent sur les blobs main d'origine (0/3) et réussissent sur le candidat (3/3), ce qui reproduit les défauts. La qualification des sélecteurs système sur les appareils physiques reste ouverte.
