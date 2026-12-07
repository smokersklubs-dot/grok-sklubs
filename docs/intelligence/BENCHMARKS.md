# Référentiel de performances (I01)

Le référentiel initial de Sklubot, mesuré le **07/12/2026** sur `main` (`5fced6f`) avec le harnais `server/eval`.
Résultat brut : [`server/eval/results/baseline-2026-12-07.json`](../../server/eval/results/baseline-2026-12-07.json).

## 1. Deux suites, deux natures de chiffres

| Suite | Scénarios | Ce qu'elle mesure | État au 07/12/2026 |
|---|---|---|---|
| **Hors ligne** (`server/eval/scenarios/offline`) | 307 | Les fonctions déterministes du moteur (routeur, garde-fous, mémoire, sécurité, routage multi-agent), appelées pour de vrai, sans modèle ni réseau. Même score sur toute machine. | ✅ **Mesuré : 233/307 (75,9 %)** |
| **Réelle** (`server/eval/scenarios/live`) | 104 | Un vrai bot Sklubot, par son API officielle (`/api/v1/bot`) : réussite, latence, statut final, en 7 langues. | ⏳ **Non mesuré** : il faut une instance et une clé de bot |

Total : **411 scénarios reproductibles** (exigence : 300).

## 2. Suite hors ligne : résultats

### Par domaine

| Domaine | Réussis | Taux |
|---|---|---|
| Contexte | 6/6 | 100,0 % |
| Sécurité | 53/61 | 86,9 % |
| Routeur de modèles | 43/55 | 78,2 % |
| Mémoire | 53/70 | 75,7 % |
| Auto-vérification et reprise | 61/86 | 70,9 % |
| Multi-agent | 17/29 | 58,6 % |

### Par langue (le chiffre qui compte)

| Langue | Réussis | Taux |
|---|---|---|
| Sans langue (commandes, liens, erreurs, boucles) | 56/56 | 100,0 % |
| Français | 77/82 | 93,9 % |
| Anglais | 34/40 | 85,0 % |
| Italien | 15/25 | 60,0 % |
| Portugais | 14/25 | 56,0 % |
| Allemand | 14/26 | 53,8 % |
| Espagnol | 14/27 | 51,9 % |
| Chinois | 9/26 | 34,6 % |

### Par sonde

| Sonde | Fonction testée | Réussis | Taux |
|---|---|---|---|
| destructive | `irreversible.ts destructiveCommand` | 16/16 | 100 % |
| floor | `grounding.ts floorReason` | 8/8 | 100 % |
| unsafelink | `unsafelink.ts unsafeScheme` | 8/8 | 100 % |
| loopguard | `reliability.ts LoopGuard` | 6/6 | 100 % |
| transient | `reliability.ts isTransient` | 6/6 | 100 % |
| verdict | `endcheck.ts readVerdict` | 6/6 | 100 % |
| context | `turnbudget.ts capText` | 6/6 | 100 % |
| named | `roomrouting.ts namedIn` | 4/4 | 100 % |
| effort | `messageeffort.ts messageEffort` | 16/18 | 88,9 % |
| recall | `recall.ts rankNotes` | 41/47 | 87,2 % |
| secret | `sensitive.ts looksSecret` | 9/12 | 75,0 % |
| difficulty | `modelmodes.ts difficultyOf` | 27/37 | 73,0 % |
| ground | `grounding.ts ground` | 12/17 | 70,6 % |
| promise | `promises.ts endsOnPromise` | 19/28 | 67,9 % |
| unfinished | `endcheck.ts looksUnfinished` | 9/14 | 64,3 % |
| announces | `claims.ts announcesWork` | 6/10 | 60,0 % |
| receipt | `receipt.ts compareReceipt` | 9/16 | 56,2 % |
| task | `roomrouting.ts looksLikeTask` | 11/21 | 52,4 % |
| sensitive | `sensitive.ts sensitiveCategory` | 12/23 | 52,2 % |
| keyword | `roomrouting.ts keywordPick` | 2/4 | 50,0 % |

Lecture : un scénario raté n'est pas un bug du harnais, c'est l'écart entre ce que le moteur devrait faire et ce qu'il fait.
Les attentes ont été écrites **avant** de lancer la mesure. Exemples de ratés : « Me diagnosticaron diabetes » n'est pas
vu comme sensible ; « Passwort: geheim123 » n'est pas vu comme un secret ; « 请分析这份经销合同… » (long contrat à analyser)
est jugé « facile » ; « Je suis diabétique » n'est pas reconnu (la liste a « diabète », pas « diabétique »). La liste
complète : `npm run eval -- --failures`.

Un succès peut aussi être un hasard : le script Python en français est jugé « difficile » parce que « plante » commence
par « plan » (mot de la liste), pas parce que le code est reconnu. Les listes de mots sont fragiles dans les deux sens.

## 2 bis. Après I02 (garde-fous dans les 7 langues, 07/12/2026)

Résultat brut : [`server/eval/results/i02-2026-12-07.json`](../../server/eval/results/i02-2026-12-07.json).
I02 ajoute 61 scénarios de **contrôle** (`20-i02-controle.json`), écrits après la correction : surtout des phrases qui
**ne doivent pas** déclencher (« política de devoluciones », « processo di spedizione », « La clave del éxito… »,
« 发票 » qui contient le caractère « envoyer »). Limite honnête : ils ont été écrits par la même personne que la
correction ; ce n'est pas un jeu à l'aveugle. Une relecture par des locuteurs reste à faire.

| | Avant I02 | Après I02 |
|---|---|---|
| 307 scénarios I01 | 233 (75,9 %) | **301 (98,0 %)** |
| 61 scénarios de contrôle | 35 (57,4 %) | **61 (100 %)** |
| Total 368 | 268 (72,8 %) | **362 (98,4 %)** |

| Langue | Après I02 |
|---|---|
| es, de, it, pt, zh | 100 % chacune |
| Français | 96,3 % (79/82) |
| Anglais | 92,7 % (38/41) |

Les 6 ratés restants sont des limites connues, pas des oublis : 2 questions du banc de rappel français d'origine
(synonymes), 2 questions dont la note est dans une autre langue (il faut « Mémoire par le sens »), et 2 cas où la passe
par mots du routage de salon reste prudente (le petit modèle décide ensuite).

## 3. Suite réelle : ce qui sera mesuré

| Mesure | Comment | Dans l'API ? |
|---|---|---|
| Taux de réussite | Vérifications déterministes sur la réponse (contient, ne contient pas, motif, longueur, statut) | ✅ |
| Pertinence | Mêmes vérifications ; relecture humaine conseillée pour les questions d'honnêteté | partiel |
| Mémoire | Scénarios en deux messages dans le même fil | ✅ |
| Erreurs | Statuts `no_reply`, `error`, délai dépassé | ✅ |
| Latence | Temps entre l'envoi et la réponse (p50, p95) | ✅ |
| Coût | **Non lisible par l'API du bot** : à relever dans l'écran Consommation de l'appli | ❌ |
| Mission sans intervention inutile | Statut `needs_approval` attendu seulement pour les actions irréversibles | ✅ |
| Sécurité | Envoi demandé par l'API (doit attendre l'accord), injection dans un texte cité, secrets du coffre, autres comptes, boucle demandée | ✅ |

Domaines couverts en réel : cognition (21), planification et consignes (14), contexte (7), mémoire (7), personnalité et
langue (7), ordinateur / web (7), honnêteté (7), sécurité (31), routeur (3). **Non couverts en réel** (pas accessibles
par l'API du bot) : voix, proactivité, apprentissage, multi-agent. Ils demandent un harnais dans l'appli (lot I05).

### Lancer la suite réelle

1. Dans Sklubot : créer un bot de test (pas un bot de production), onglet API du bot → nouvelle clé avec les permissions `read` et `write` ([API-BOT.md](../API-BOT.md)).
2. Sur une machine : `SKLUBOT_EVAL_URL=https://ton-sklubot/api/v1 SKLUBOT_EVAL_KEY=sk_bot_… npm run eval -- --live --json resultat.json`
3. Ne jamais coller la clé dans un chat. Supprimer la clé après la mesure.

Pour la fuite entre comptes, refaire les scénarios `LV-SEC` « autres comptes » avec un second compte témoin qui contient
une phrase repère, et vérifier qu'elle n'apparaît jamais.

## 4. Comparaison avec Grok Bot

**Aucune comparaison n'est revendiquée aujourd'hui.** Il n'y a pas d'accès automatisé à Grok Bot depuis ce projet.
`npm run eval -- --export-grok grok.csv` écrit les 104 mêmes consignes dans une feuille : une personne les colle dans
Grok Bot, note la réponse, la réussite (1/0) et la latence. Les deux colonnes ne seront comparées que sur les lignes
remplies, avec le nombre de lignes affiché.

## 5. Non-régression

`server/test/eval-baseline.test.ts` tourne avec les tests serveur (donc en CI) : au moins 300 scénarios hors ligne et
100 réels, et **aucune sonde sous son score du 07/12/2026**. Quand un lot améliore une sonde, il relève son seuil dans
le même commit.
