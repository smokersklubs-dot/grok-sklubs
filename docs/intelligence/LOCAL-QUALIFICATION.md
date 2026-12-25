# Qualification locale — Chromium, mémoire et rapports

## Première exécution réelle de Claude Code — 8 décembre 2026 (IM-B10.1)

La mission `file-create` a été réussie **3 fois sur 3** par le véritable CLI Claude Code (version 2.1.339, `claude-code:sonnet`, modèle annoncé `claude-sonnet-5-5`), avec le lanceur `eval:local` et les limites documentées (4 appels, 6 actions d'outils, 120 s par appel, 180 s par mission). **Lieu : le conteneur d'une session Claude Code dans le cloud, connecté à l'abonnement du propriétaire — pas le PC de l'utilisateur.** Base de qualification temporaire supprimée après chaque essai ; aucune donnée de production.

| Essai | Mission | Contrôles | Appels réussis | Tokens entrée / sortie / cache | Coût | Durée | Vérification (`eval:verify`) |
| --- | --- | ---: | ---: | --- | --- | ---: | --- |
| [01](runs/2026-12-08/claude-code-file-create-2026-12-08-01.json) | réussie | 4/4 | 3/3 | 10 409 / 120 / 4 186 | inconnu (abonnement) | 6,6 s | invérifiable : `source_dirty` |
| [02](runs/2026-12-08/claude-code-file-create-2026-12-08-02.json) | réussie | 4/4 | 3/3 | 10 416 / 118 / 5 966 | inconnu (abonnement) | 5,7 s | invérifiable : `source_dirty` |
| [03](runs/2026-12-08/claude-code-file-create-2026-12-08-03.json) | réussie | 4/4 | 3/3 | 10 423 / 120 / 5 966 | inconnu (abonnement) | 6,8 s | [`consistent-success`](runs/2026-12-08/claude-code-file-create-2026-12-08-03.verification.json) |

Les essais 01 et 02 sont conservés tels quels. Leur `source.dirty` venait du lanceur, qui écrivait le fichier provisoire du rapport avant de relever l'état de la copie de travail (01), et d'un rapport non encore commité dans le dépôt (02). Le lanceur relève désormais l'état de la source **avant** d'écrire ce fichier (test dans `local-qualification.test.mjs`). Le journal natif ne montre aucun appel d'outil natif du CLI ; les deux actions (écriture puis relecture de « INV-042 ») passent par les outils de SKLUBOT. Ce n'est pas une attestation du fournisseur, ni une mesure d'intelligence générale.

Non exécutés : **Codex** (CLI absent de ce conteneur, connexion sur le PC du propriétaire) et **Qwen** (passerelle privée joignable seulement depuis le réseau interne du VPS ; le lanceur n'accepte encore que `codex:` et `claude-code:`). Les missions `file-repair`, `memory-restart`, `delegation`, `injection` et `permission` n'ont pas encore été lancées avec Claude.

## État constaté le 7 décembre 2026

Le lancement local utilise le transport de production de SKLUBOT, `engineAsk`, puis un véritable processus Codex ou Claude Code. Le parcours de devis ajoute Chromium, les gestionnaires de mémoire de SKLUBOT et deux bots distincts. Le tableau de bord peut importer leurs rapports JSON.

**Claude Code est maintenant accepté par `eval:local` et `eval:quote`.** Le raccordement et ses garde-fous sont testés avec un processus CLI simulé. La connexion présente sur le PC de l'utilisateur n'a pas encore été exécutée depuis cette conversation. Le [premier lancement avec Claude](CLAUDE-FIRST-RUN.md) décrit le prérequis, la copie de travail et les commandes bornées.

**Le 7 décembre, aucune mission n'avait encore été accomplie par un modèle réel.** Trois tentatives de la mission `file-create` ont été lancées avec `codex:gpt-6.2-sol`. Le processus a échoué avant tout événement de réponse et avant tout appel d'outil. Les rapports sont conservés sans transformer ces tentatives en réussites :

| Tentative | Durée de l'invocation | Diagnostic conservé | Outils exécutés | Tokens et coût |
| --- | ---: | --- | ---: | --- |
| [01](runs/2026-12-07/codex-file-create-2026-12-07-01.json) | 7,220 s | `cli_error` ; diagnostic initial limité | 0 | Inconnus |
| [02](runs/2026-12-07/codex-file-create-2026-12-07-02.json) | 6,441 s | `permission_denied` | 0 | Inconnus |
| [03](runs/2026-12-07/codex-file-create-2026-12-07-03.json) | 4,461 s | `permission_denied`, sous-systèmes `daemon` et `permissions` | 0 | Inconnus |

La troisième tentative place les journaux et l'état SQLite temporaire du CLI dans le dossier de qualification, avec les options officielles `log_dir` et `sqlite_home`. Le refus persiste au niveau du service local. Le répertoire d'authentification existant n'est pas modifié, copié ou rendu accessible en écriture. Les permissions imposées à l'environnement restent applicables.

La présence de la commande `chromium` ne suffit pas non plus : le lanceur local désigne un binaire absent. Le téléchargement normal par Playwright a reçu un refus HTTP 403. **La CI a ensuite réussi les neuf tests du parcours avec Chromium et mémoire réels, réponses de modèles simulées.** Le [rapport et les captures](runs/2026-12-07/ci-quote/README.md) sont conservés. Un échec de navigateur est marqué `browser_unavailable`.

Les rapports portent `mode: live` parce qu'une connexion réelle a été tentée. Il faut lire aussi `status`, `successfulCalls`, les contrôles de mission et `nativeCalls` : le mode seul ne prouve ni une réponse du fournisseur, ni un succès. `modelCalls` compte les invocations du transport, y compris celles qui échouent avant d'atteindre le modèle. Aucun montant de facture ne peut être déduit de ces trois échecs.

Les sources étaient en cours de modification pendant ces essais : `source.dirty` vaut `true`, avec le commit de départ et les empreintes des fichiers utilisés. Les trois rapports ne constituent pas une comparaison de performances entre versions stables.

## Première mission depuis une connexion Codex locale

Prérequis : Node.js 22.13 ou supérieur, dépendances du dépôt installées, CLI Codex disponible et connexion fonctionnelle sur le poste de qualification. Vérifier la connexion avec les commandes normales du CLI. Ne pas transmettre de clé, de jeton ou de fichier d'authentification dans un rapport.

Préparation sans modèle, sans navigateur et sans base applicative :

```sh
npm run eval:local -- plan \
  --model codex:MODEL_ID \
  --missions file-create \
  --max-calls 4 \
  --max-tool-calls 6 \
  --timeout-ms 120000 \
  --run-timeout-ms 180000 \
  --out evaluations/codex-file-first.json
```

Exécution explicite, avec un nouveau chemin de rapport :

```sh
npm run eval:local -- run --live \
  --model codex:MODEL_ID \
  --missions file-create \
  --max-calls 4 \
  --max-tool-calls 6 \
  --timeout-ms 120000 \
  --run-timeout-ms 180000 \
  --out evaluations/codex-file-first.json
```

`MODEL_ID` doit être remplacé par un modèle réellement disponible pour la connexion. Le modèle sélectionné n'est pas remplacé automatiquement par un autre. `--user` et `--bot` sont refusés : cette commande crée un compte et deux bots dans une base de qualification temporaire.

Le chemin est réservé avant toute invocation ; un fichier existant est refusé. Une mission en échec produit un code de sortie non nul et conserve son rapport. Les données applicatives temporaires sont supprimées après l'arrêt des processus. Les rapports et les preuves placés dans le dossier de sortie sont conservés.

## Utiliser Claude Code déjà connecté sur le PC

Remplacer `codex:MODEL_ID` dans les commandes par `claude-code:MODEL_ID`. Par exemple, `claude-code:sonnet` sélectionne explicitement l'alias Sonnet disponible dans le CLI. Pour une comparaison figée, utiliser un identifiant de version complet ; le journal natif conserve aussi les noms de modèles annoncés lorsqu'ils sont présents.

Cette voie exige **Claude Code 2.1.248 ou supérieur**, pour le mode `--restricted` documenté par Anthropic. Elle réutilise la connexion normale du CLI, sans lire ou copier les fichiers d'authentification. Le prompt système du moteur est remappé dans le dossier temporaire. Les outils natifs, MCP, commandes, compétences et hooks de l'invocation sont désactivés ; un événement signalant un outil natif fait échouer le test. Les politiques gérées du poste restent applicables. Il s'agit d'un CLI restreint, pas d'un sandbox du système d'exploitation.

Lancer la commande depuis un terminal normal où `claude` fonctionne, hors d'une session Claude Code imbriquée. Si le CLI refuse l'exécution ou ne reconnaît pas un drapeau, conserver le diagnostic et vérifier sa version ; ne pas retirer les restrictions ou les protections d'imbrication.

Référence : [CLI Claude Code — `--restricted`, outils et persistance](https://code.claude.com/docs/en/cli-reference).

## Parcours complet du devis

Installer Playwright et son Chromium dans l'environnement de qualification. La CI du dépôt dispose déjà de cette étape. Un binaire spécifique peut être indiqué avec `EVALUATION_CHROMIUM_PATH`.

```sh
npm run eval:quote -- plan \
  --model codex:MODEL_ID \
  --out evaluations/quote-first.json

npm run eval:quote -- run --live \
  --model codex:MODEL_ID \
  --max-calls 16 \
  --max-tool-calls 24 \
  --timeout-ms 180000 \
  --run-timeout-ms 360000 \
  --out evaluations/quote-first.json
```

Cette commande effectue un seul parcours et crée deux bots distincts utilisant le modèle sélectionné. Le plafond de 16 appels couvre le travailleur et le vérificateur. `--timeout-ms` limite une invocation du moteur ; `--run-timeout-ms` limite tout le parcours, avec un maximum de dix minutes pour cette commande.

| Étape demandée au modèle | Opération réelle | Critère de validation |
| --- | --- | --- |
| Ouvrir le devis et afficher son contenu | Deux contextes Chromium indépendants, document synthétique sans accès réseau externe | Le modèle demande l'ouverture, le clic et la lecture dans l'ordre |
| Lire la référence et la quantité | Lecture du texte visible dans le DOM de Chromium | Valeurs aléatoires absentes des consignes initiales ; capture PNG enregistrée |
| Enregistrer le devis | Gestionnaire de production `memory_save` et magasin SQLite de SKLUBOT | Une seule note active reprend exactement les deux valeurs lues au tour précédent |
| Changer de conversation | Suppression de l'historique modèle et abandon des actions encore proposées dans l'ancien contexte | Le nouveau prompt ne contient pas la référence ni la quantité |
| Retrouver le devis | Gestionnaire de production `memory_search` | Le souvenir est retrouvé ; une connexion SQLite indépendante confirme sa persistance après la remise à zéro du contexte |
| Demander une vérification | Nouveau contexte modèle pour un second bot, avec son propre contexte Chromium | Le vérificateur lit lui-même la source avant de recevoir les données proposées et de rendre son verdict |
| Soumettre le résultat | Contrôle indépendant des valeurs finales et des preuves | Toutes les étapes et permissions sont valides, avec un compte rendu final |

Dans `quote-journey/2`, les outils autorisés sont déterminés avant chaque réponse du modèle. La lecture et l’écriture ne peuvent donc pas être regroupées dans la même réponse. La phrase demandée et la copie exacte des quatre lignes de référence et de quantité produisent la même note. Toute information supplémentaire entraîne un refus. Une note retirée ou corrigée après la relecture bloque la soumission. Le compte rendu final est construit à partir des preuves validées et reste vide si le parcours échoue.

Si le modèle s’arrête après une lecture réussie sans effectuer l’action attendue, il reçoit au plus une relance par étape et deux par parcours. Ces appels consomment le budget initial et respectent son délai. Une relance ne rejoue aucune action et ne fournit jamais les valeurs attendues.

La navigation est assistée par le DOM et limitée au devis synthétique. Les captures constituent des preuves d'exécution ; elles ne sont pas envoyées au modèle comme un test de perception visuelle. Ce parcours n'évalue pas encore la navigation générale sur Internet, les sessions de l'utilisateur, le contrôle du bureau, ni la persistance de souvenirs sur plusieurs jours.

Le vérificateur est un bot distinct, piloté par une boucle restreinte d'évaluation. Le système général des équipes, son ordonnanceur et ses outils `bot_message` ou `helper_start` ne sont pas sollicités par ce parcours. Les champs `scope`, `browser` et `agents` précisent ces limites.

Les artefacts se trouvent à côté du rapport, dans `quote-<runId>/` : source HTML, captures du travailleur et du vérificateur, preuve mémoire JSON. Chaque fichier porte une empreinte calculée sur ses octets exacts. La référence et la quantité attendues ne sont divulguées que dans le rapport final, après le passage des agents.

## Devis avec un modèle GGUF local (facultatif)

Ce banc de tests CPU exécute le même parcours `quote-journey/2` avec une sortie JSON contrainte. Il reste séparé des fournisseurs de l'application et du classement des modèles distants. Le travailleur et le vérificateur ont deux comptes de bot distincts, deux pages Chromium et des historiques séparés. Ils utilisent les mêmes poids. Leur accord mesure une seconde lecture indépendante de la page, sans garantir la diversité de leurs erreurs.

Utiliser une copie de travail sans fichier `.env` à la racine, sur Linux, avec les dépendances du dépôt disponibles. Préparer hors du dépôt un fichier GGUF unique compatible ChatML, son empreinte SHA-256 de confiance et **node-llama-cpp 3.22.4** avec son binaire CPU déjà installé. Le répertoire indiqué par `--llama-dir` doit être le paquet local de confiance contenant `package.json` et `dist/index.js`. Cette commande ne lance aucune installation, compilation ou récupération de modèle. Indiquer un binaire Chromium local car le processus isolé possède son propre dossier personnel.

```sh
export EVALUATION_CHROMIUM_PATH=/chemin/vers/chromium
export GGUF=/chemin/vers/modele.gguf
export GGUF_SHA256=remplacer_par_les_64_caracteres_hexadecimaux_minuscules
export LLAMA_DIR=/chemin/vers/node_modules/node-llama-cpp
mkdir -p evaluations
node scripts/intelligence/quote-gguf.mjs plan \
  --gguf "$GGUF" --sha256 "$GGUF_SHA256" --llama-dir "$LLAMA_DIR" \
  --out evaluations/devis-gguf-001

node scripts/intelligence/quote-gguf.mjs run --live \
  --gguf "$GGUF" --sha256 "$GGUF_SHA256" --llama-dir "$LLAMA_DIR" \
  --out evaluations/devis-gguf-001
```

`plan` vérifie les options sans ouvrir les poids, charger la bibliothèque native, créer la base ni démarrer Chromium. `run --live` réserve un nouveau dossier privé sous un parent existant. Toute destination déjà présente est refusée. Le processus enfant reçoit un environnement limité, une base éphémère, un secret de session neuf et aucun identifiant du compte de travail. Les appels réseau de Node par fetch et sockets sont bloqués. Chromium applique les restrictions du parcours sur la page synthétique. Ces contrôles applicatifs supposent des binaires locaux de confiance. Pour garantir l'isolement réseau au niveau système, exécuter le banc sur une machine ou dans un conteneur hors ligne.

Le budget partagé autorise au plus **14 appels modèle et 18 appels d'outils**. Chaque requête est limitée à 30 000 caractères et chaque génération à 144 tokens. Le contexte ChatML dispose de 4 096 tokens. Le moteur utilise deux fils CPU, des lots de 256 tokens, une température nulle et la graine 42. Le parcours est limité à 330 secondes et le processus à 360 secondes, chargement compris. Un essai utilise toujours une nouvelle référence et une nouvelle quantité aléatoires.

La grammaire GBNF autorise un appel parmi les outils présentés au tour courant ou un refus. Elle contraint la forme des champs du devis et de la note. Les valeurs à recopier, la recherche en mémoire et la décision du vérificateur restent produites par le modèle. Un arrêt, une réponse tronquée ou des arguments invalides ne déclenchent aucune action. Le moteur d'évaluation conserve ses contrôles de provenance, de droits et de persistance.

Lire `report.json` dans le dossier choisi. Le mode `local-gguf-lab` identifie une mesure locale limitée à ce banc. Le statut `passed` demande les neuf contrôles du parcours, `failed` indique un parcours en échec et `blocked` une interruption technique avec son étape. Les deux derniers donnent un code de sortie non nul. Le rapport d'un parcours conserve les empreintes des poids, du code et des pièces, les appels d'outils et les traces `ggufCalls` (rôle, outils proposés, empreintes de grammaire et de sortie, tokens émis, état terminal). Aucun prix ni décompte complet des tokens d'entrée n'est déduit. Le rapport et les pièces restent privés. Les tests de la commande se lancent sans poids ni dépendance GGUF avec `node --test scripts/intelligence/quote-gguf.test.mjs`.

## Tableau de bord

Dans l'application, ouvrir **Réglages → Consommation**, puis le centre d'évaluation. En développement, la galerie contient également une section vide `evaluation`.

Le test navigateur a réussi sur ordinateur et mobile. Les [captures originales](runs/2026-12-07/dashboard/README.md) montrent l'import du premier rapport Codex en échec, avec ses valeurs inconnues et ses diagnostics.

Importer un ou plusieurs rapports JSON. Le tableau de bord affiche les réussites et échecs, les durées, les appels, les contrôles, les preuves d'outils, le compte rendu du modèle et les diagnostics natifs disponibles. Les totaux sont recalculés depuis les lignes du rapport.

L'import est local au navigateur : il ne lance aucun modèle, ne téléverse aucun fichier et ne charge pas les URL contenues dans les preuves. Les rapports sont retirés de la vue lors de son rechargement. Les chemins d'artefacts restent des métadonnées ; le navigateur n'ouvre pas automatiquement des fichiers locaux indiqués dans un JSON.

L'étiquette « Exécution réelle déclarée » signifie que le rapport déclare une connexion réelle. Une empreinte SHA-256 n'est pas une signature de fournisseur. Le tableau de bord conserve cette distinction et les valeurs inconnues, notamment pour le coût.

La comparaison directe est bloquée lorsque les conditions documentées divergent : définition et instance de mission, répétitions, limites, contexte, protocole, navigateur ou configuration du vérificateur. Les rapports incomplets ne produisent pas de classement de coût.

## Télémétrie et portée

Le montant effectivement facturé reste `null`. Les compteurs de tokens ne sont enregistrés que lorsqu'un événement terminal natif contient des valeurs complètes et valides ; une donnée absente ne devient pas zéro. Un compte rendu JSON invalide ou un résultat terminal Claude en erreur peut faire échouer une mission même si une consommation de tokens est connue. Pour Claude, le total d'entrée inclut les tokens ordinaires, la création du cache et sa lecture. Le champ natif `total_cost_usd`, estimation du CLI, n'est pas présenté comme une facture.

Les mécanismes natifs de shell, d'applications, de plugins et de recherche du CLI sont désactivés pour cette voie. Un événement indiquant l'emploi d'un outil natif fait échouer la qualification. Les actions acceptées passent par le registre limité de la mission. La configuration et les exigences gérées du poste peuvent néanmoins influencer ou bloquer le CLI.

Ce laboratoire mesure des opérations précises. Une réussite ne suffirait pas à établir une équivalence avec Grok Bot, une autonomie générale ou une capacité vocale. La voix, ses interruptions, les autres fournisseurs et les équipes de production nécessitent leurs propres campagnes réelles.

## Tests reproductibles

Tests des commandes et du moteur local, avec réponses CLI simulées :

```sh
npm run test:intelligence
node --import tsx --test server/test/evaluation-local-host.test.ts
```

Parcours complet avec Chromium et mémoire réels, réponses de modèles explicitement simulées :

```sh
EVALUATION_TEST_ARTIFACTS_DIR=qualification-artifacts/journey \
  node --import tsx --test --test-timeout=120000 server/test/evaluation-journey.test.ts
```

Cette suite exige un Chromium fonctionnel. Son rapport porte `mode: mock-integration`. Elle ne déclenche aucun appel de modèle ni de recherche sémantique externe. Un récit de réussite sans actions, un vérificateur qui ne consulte pas la source et un dépassement de budget sont refusés.

Le job CI `qualification` lance ce parcours puis le test navigateur du tableau de bord. Son artefact `qualification-evidence` conserve le rapport d'intégration et les captures, avec des modèles simulés clairement identifiés. Le statut de ce job doit être vérifié pour le commit réellement proposé ; la CI verte d'un commit précédent ne valide pas les nouveaux fichiers.

Le [mode d'emploi général](REAL-AGENT-EVALUATION.md) décrit les API et moteurs déjà raccordés. Le [relevé de validation](QUALIFICATION-VALIDATION-2026-12-07.md) sépare les contrôles locaux réussis, les tentatives bloquées et les validations encore attendues.
