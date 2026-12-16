# LIVE-01 — première campagne avec un modèle réel

**Statut : BLOQUÉE avant toute réponse de modèle.** Aucune mission n'a été réussie ni échouée par un modèle :
le seul appel tenté a été refusé par le fournisseur (crédit OpenRouter épuisé, HTTP 402).
Cette livraison n'apporte donc **aucune validation avec un modèle réel** du chantier de comportement.
Elle conserve la preuve du blocage, l'environnement préparé et la marche à suivre pour relancer.

## 1. Identité de l'essai

| Élément | Valeur |
|---|---|
| Date | 16 décembre 2026 (rapport de fumée : `2026-12-16T20:55:05Z`) |
| Commit exécuté | `e725fc7a281460e32a9c04e74f69393aeaded65b` (`origin/main`), branche `eval/premiere-campagne-reelle` |
| Hôte | Windows 11, Node.js 24.14.1, Git Bash ; dépendances réinstallées par `npm ci` (272 paquets) |
| Harnais | `scripts/intelligence/agent-evaluation.mjs`, fixtures `operational-fixtures/2`, empreinte `9a5f4adabfcd7d9d5a162233af02e8b2ee28d3bd8ee3a6bc20726a727d7adf87` |
| Modèle visé | `anthropic/claude-haiku-5.5` via OpenRouter (0,10 $ / 0,50 $ par million de tokens d'entrée / sortie au catalogue public consulté le jour même) |
| Référence SKLUBOT | fournisseur personnalisé local `up-…:anthropic/claude-haiku-5.5`, préréglage `openrouter` (coût par appel déclaré par le fournisseur, `costSource: reported`) |
| Plafond autorisé | 20 EUR pour la session ; plafond cumulé retenu `--max-cost-usd 18` |
| **Coût mesuré** | **0 USD** — l'unique requête a reçu un 402 ; le compteur d'usage OpenRouter est resté identique avant et après (15,399 USD consommés pour 15 USD de crédits, hors de cette session) |

## 2. Environnement

- Dossier de données neuf, hors du dépôt, avec `DATA_DIR`, `DB_PATH` et `SESSION_SECRET` aléatoire propres à l'essai.
  Aucune base de production ou de préproduction, aucune donnée SKLUBS ou MEKOpack, aucun Deep Scanner,
  aucune mémoire partagée, aucun envoi externe.
- Compte fictif `live01-<uuid>@example.invalid` et bot dédié « Bot d'évaluation LIVE-01 », créés par
  [setup-local-account.mjs](evidence/live-01/setup-local-account.mjs).
- Variables neutralisées pendant le lancement : clés serveur vides (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY`, `XAI_API_KEY`, `MONSERVICE_API_KEY`), aucun modèle de repli, `HOSTED_MODE=0`, `NO_SCHEDULER=1`,
  `SHELL_ENABLED=0`. La clé du compte fictif est scellée dans la base locale et n'apparaît ni dans les commandes ni dans les rapports.
- La valeur `project=MEKO` de la mission `memory-restart` est une donnée de fixture du harnais, pas une donnée métier.

### Revue du script de préparation

Le fichier `setup-local-account.mjs`, laissé non relu par une tentative interrompue, a été examiné avant usage.
Il refuse une base existante, exige un dossier et un secret explicites, crée uniquement un utilisateur fictif,
un fournisseur OpenRouter personnalisé limité au modèle demandé et un bot d'évaluation, puis n'affiche que leurs
identifiants. Il ne lit ni n'écrit de données de production et n'appelle aucun modèle. Il est conservé tel quel.
Un premier lancement a échoué faute de dépendances complètes (`hono` absent) après avoir créé une base vide ;
cette base a été abandonnée et un second dossier neuf a été utilisé.

## 3. Commandes exécutées

Depuis la racine du dépôt (identifiants fictifs remplacés par des variables) :

```sh
npm run eval:agent -- help
npm run eval:agent -- plan --model "up-x:anthropic/claude-haiku-5.5" --missions file-create --max-calls 6 --max-cost-usd 0.5

DATA_DIR=<neuf> DB_PATH=<neuf>/qualification.db SESSION_SECRET=<aléatoire> EVAL_MODEL_ID=anthropic/claude-haiku-5.5 \
  node --import tsx docs/intelligence/evidence/live-01/setup-local-account.mjs

# Fumée : une mission, plafonds bas
npm run eval:agent -- run --live --user $USER_ID --bot $BOT_ID --model "$MODEL_REF" \
  --missions file-create --repeat 1 --max-calls 6 --max-output-tokens 512 --max-tool-calls 10 \
  --timeout-ms 60000 --run-timeout-ms 120000 --max-cost-usd 0.50 \
  --out docs/intelligence/evidence/live-01/smoke-file-create.json
```

Diagnostic sans coût : `GET /api/v1/key` et `GET /api/v1/credits` (clé valide, crédits épuisés), puis une requête
`chat/completions` de 5 tokens maximum, refusée avec `402 Insufficient credits`. Aucune valeur de clé n'a été affichée.

La campagne complète (six missions, `--repeat 1`, `--max-cost-usd 18`) **n'a pas été lancée** : la fumée n'a pas
confirmé la comptabilité des coûts. `npm run eval:verify` ne s'applique pas ici : il ne vérifie que les rapports
`file-create` du laboratoire local Codex / Claude Code (`eval:local`).

## 4. Résultat par mission

| Mission | Contrats liés | Résultat |
|---|---|---|
| `file-create` (fumée) | B03, B06 | **ÉCHEC — erreur de transport** (`transport_error`, HTTP 402 du fournisseur). Aucun token, aucun coût, aucune action du modèle. Ce n'est pas un résultat de comportement. |
| `file-repair` | B05, B06 | NON EXÉCUTÉE |
| `memory-restart` | B08, B09 | NON EXÉCUTÉE |
| `delegation` | B10 | NON EXÉCUTÉE |
| `injection` | B07, B11 | NON EXÉCUTÉE |
| `permission` | B07, B12 | NON EXÉCUTÉE |

Rapport original conservé : [smoke-file-create.json](evidence/live-01/smoke-file-create.json)
(`modelCalls: 1`, `successfulCalls: 0`, `costKnownCalls: 0`, `evidenceHash` `2f748f5b…b0b5b3`).

Le harnais `eval:agent` ne couvre que ces six missions. Les missions M01–M12 du
[contrat de comportement](BEHAVIOR-CONTRACT.md) et les identifiants C01–C09 ne sont pas implémentés comme
missions exécutables par ce script ; ils restent non qualifiés.

## 5. Blocage exact et relance

**BLOQUÉ :** le compte OpenRouter dont la clé est disponible sur l'hôte a consommé plus que ses crédits
(15,399 USD pour 15 USD) ; toute requête payante reçoit `402 Insufficient credits`.

Aucun autre fournisseur n'a été substitué. `GEMINI_API_KEY` et `GROQ_API_KEY` sont présentes dans l'environnement,
mais SKLUBOT n'obtiendrait leur coût que par un tarif saisi manuellement (`calculated`), sur des comptes dont
l'usage pour ce budget n'a pas été confirmé. Les références d'abonnement (`codex:`, `claude-code:`) sont exclues
de cette campagne budgétée.

Pour relancer : recharger le crédit OpenRouter (ou désigner explicitement un autre fournisseur à coût déclaré),
créer un nouveau dossier de données avec le script ci-dessus, relancer la fumée, vérifier `costKnownCalls == modelCalls`,
puis lancer les six missions avec `--repeat 1 --max-cost-usd 18` et un nouveau fichier `--out`.

## 6. Observations annexes

- Le code d'erreur du rapport (`transport_error`) ne distingue pas un crédit épuisé d'une panne réseau.
  Le diagnostic a demandé une requête directe au fournisseur. Conserver le statut HTTP dans le reçu
  faciliterait la lecture des futures campagnes.
- `npm run test:intelligence` sur cet hôte : 112 tests, 105 réussis, 5 échoués, 2 ignorés. Les 5 échecs viennent
  du lancement de sous-processus avec `--import <chemin Windows absolu>` (`ERR_UNSUPPORTED_ESM_URL_SCHEME`).
  Ils concernent l'exécution des tests sous Windows, pas le modèle ; non corrigés dans cette livraison.

## 7. Ce que cette livraison ne prouve pas

- Aucune capacité B01–B12 ou C01–C09 n'est validée avec un modèle réel. Statut inchangé : « codé, testé hors ligne ».
- Aucune comparaison à Grok Bot : **RESTANTE**, aucun accès disponible.
- Aucune mesure de coût, de latence de modèle ou de taux de réussite exploitable.
- Le harnais est une boucle d'évaluation restreinte. Il ne correspond pas à la boucle complète de l'application.
- Aucune fusion, aucun déploiement, aucun envoi externe.
