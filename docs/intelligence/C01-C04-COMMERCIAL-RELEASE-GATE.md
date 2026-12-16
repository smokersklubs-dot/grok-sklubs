# C01–C04 — Commercial release qualification gate
Date: 2026-12-09. Reference PR #124 head 7bd265bbcf088165d42182edbf442191cb9f71f4 (79 commits, 105 changed files, draft, mergeable=false as returned by connector). CM07 PR #118 head 68725e59dfcd336fee697eef75b3a19b44fd61e7, draft, base release/product-master. Pull-request and push workflow lookup for #124 head returned no runs; this is unknown CI status, not proof of failure or success. Direct check-runs URL unsupported by connector. Do not merge on this evidence.

## Owner direction
Finish the existing product, not another application. Preserve existing screens, companion design, colors, navigation, options and native architecture. Freeze nonessential feature additions until release gates pass. REA remains independent implementation of missing behaviors only, after existing-code inventory; no new incompatible imports or separate engines. No new paid service. Private SKLUBS data must not enter Deep Scanner or collective memory; private space only by distinct explicit permission.

## Actual requalification on this reference
Node v22.16.0, local isolated temp directory, no production data, no network/model calls.
Reconstructed five published files, verified exact Git blob hashes before adapting only test import extensions .js to .ts:
- server/src/agent/ask-receipts.ts 4b1fe257e89342914e641c3f3fce4e4ff08303f8
- server/src/migrations/038-agent-ask-receipts.ts 6773add74d11488833d84fd6820342dc99c26d59
- server/test/agent-ask-receipts.test.ts 0fd13e2035d3d18448163452bf452491311ca492
- server/src/command-link-history.ts 602739dfba97da4ea51e96f19afd6cd1b4e09507
- server/test/command-link-history.test.ts 8eb2c6152a954f3759ede5ee10141136089ab30e

Command: node --experimental-transform-types --disable-warning=ExperimentalWarning --test server/test/*.test.ts (only the two reconstructed test files in the temp directory).
TAP: 6 tests, 6 pass, 0 fail, 0 skipped, 0 cancelled, 453.567075 ms. Covered persistent receipts, foreign/stale identities, rollback of duplicate insertion, reciprocal link direction, bounded history and deterministic ties. This is not a full checkout, full application integration test, typecheck, browser, live model or production proof.

## Release gates (all mandatory for advertised capabilities)
| Gate | Owner / existing native anchor | Required acceptance evidence | Current status |
|---|---|---|---|
| FIN01 | Reviewed integration branch, Git/CI, existing migrations | Resolve actual PR conflicts, coordinate migrations 37/38 with parallel branches, no duplicate schemas; npm ci/typecheck/build/tests on exact SHA; all required checks green | Blocked / unknown CI |
| FIN02 | agent/team, loop, ask-receipts, restartguard, native queue | Persist consumption ACK at durable history boundary; recover uncertain live_offered without replaying external effects; crash scenarios and owner isolation; no duplicate safe replies | Partial |
| FIN03 | CM07 #118, Guardian, Power Manager | One central ledger; verified PC/Contabo resource admission, capacity telemetry, fencing, loss of GPU and safe fallback | Not qualified |
| FIN04 | Existing terminal, SSH allowlist, native workspace | Real Docker/tmux/SSH disconnect/reconnect, profile revocation incl same ID changes, scoped SFTP, unsafe paths refused | Partial |
| FIN05 | Existing Chief of Staff, Chantiers, Constellation | Three concurrently active agents, actual structured exchanges, independent review, truthful states, failure/recovery, owner approvals | Not qualified |
| FIN06 | Existing connectors/Creative Studio/attachments | Test actual configured integrations, exports, n8n/Postiz test accounts if authorized; absent configuration explicit, no dummy success or unsolicited publishing | Not qualified |
| FIN07 | Existing UI and companion stack | Browser and Android E2E, responsive/accessibility, valid GLB assets and physical device performance for advertised 3D options | Not qualified |
| FIN08 | Existing auth, privacy, audit, billing | Tenant isolation, secrets, sandbox, prompt injection, quotas and spend, backups/restoration, onboarding and account lifecycle; critical/high defects resolved; accurate customer-facing feature/price terms | Not qualified |
| FIN09 | Existing Coolify staging and rollout | Backup and proven restore, staging exact SHA, smoke/observability/controlled load, rollback, explicit approval before production rollout | Not performed |

## Commercial acceptance
No percentage of completion inferred from commit count. Each gate must have exact SHA, executed commands, environment, test results and limitations. A feature shown in UI is not evidence that it works. Keep unavailable capabilities explicitly unavailable rather than promise them to customers. Controlled beta only after its own security/functional gates and actual user onboarding pass. General release only after all applicable gates pass.
Next execution: FIN01 + FIN02 before any cosmetic work. Use FINAL-MASTER-C01-C04.4-TO-C04.9.md and REA-CLEAN-ROOM-CONSOLIDATION.md; review latest refs and cross-branch contracts before changes. No merge or deploy authorized by this document.

## Mise à jour du 16 décembre 2026 (main `e725fc7a`)
Le contenu ci-dessus reste l'état du 9 décembre. Cette section ne modifie que les statuts vérifiables le 16/12, sans exécuter de nouvelle campagne.
Référence : [audit de sortie du 16/12](../release/AUDIT-SORTIE-2026-12-16.md). États autorisés : REMAINING, BLOCKED, CODED_NOT_TESTED, PASS_LOCAL, PASS_STAGING, PASS_PHYSICAL, PASS_PRODUCTION, FAIL, SKIP.

Faits vérifiés le 16/12 :
- PR #124 et PR #118 : fermées sans fusion (`gh pr view 124|118 --json state,mergedAt` → `CLOSED`, `mergedAt` vide). Elles ne sont plus les références de ces portes.
- PR #217 fusionnée le 15/12, commit [`3f1682e5`](https://github.com/smokersklubs-dot/grok-sklubs/commit/3f1682e59898b631145171ca55f27b8628727232) : durcissement P0 de C01 à C04 (voir [COGNITIVE-IMPLEMENTATION-STATUS.md, section 7](COGNITIVE-IMPLEMENTATION-STATUS.md#7-mise-à-jour-du-16-décembre-2026)).
- [CI `ci` réussie sur `e725fc7a`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49865139666) : job `server` 3 741 tests, 0 échec, 4 ignorés ; `npm run test:intelligence` 112/112.
- Production `https://sklubot.sklubs.fr/api/health` → `commit` `e725fc7a`, `status` `ok` (lu le 16/12 vers 19:08 UTC). La production suit `main` automatiquement.
- Préprod `https://sklubot-preprod.sklubs.fr/api/health` → `commit` `unknown` ; sa branche selon l'audit (`claude/peaceful-hypatia-i41yml`) a 129 commits de retard sur `main` (`git rev-list --count`).

| Gate | Statut au 16/12 | Preuve | Reste |
|---|---|---|---|
| FIN01 | PASS_LOCAL (CI) | Run [49865139666](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49865139666) sur `e725fc7a` ; #124 fermée | Workflow `android` non lancé sur `e725fc7a` ; iOS et application ordinateur non compilés sur `main` (audit, porte P4) |
| FIN02 | Non revérifié (statut du 09/12 conservé : Partial) | — | Scénarios de crash et de reprise sans rejeu |
| FIN03 | REMAINING | #118 fermée sans fusion ; matériel (RTX 4060, Guardian) non qualifié selon l'audit (porte P4) | Inventaire matériel et admission réelle |
| FIN04 | Non revérifié (statut du 09/12 conservé : Partial) | SFTP/PTY non qualifiés selon l'audit (porte P4) | Essais Docker/tmux/SSH réels |
| FIN05 | Non revérifié (statut du 09/12 conservé : Not qualified) | — | Trois agents réels simultanés |
| FIN06 | REMAINING | Social, Design et Workflow sans parcours réel abouti selon l'audit | Recettes en préprod alignée |
| FIN07 | REMAINING | Tests web en CI verts (PASS_LOCAL) ; aucun test physique réussi selon l'audit | Appareils physiques et boutiques |
| FIN08 | REMAINING | Abonnements Paddle codés et désactivés (`server/src/billing/subscriptions.ts:33`), 21 tests hors ligne verts en CI, jamais testés en sandbox | Paddle sandbox, restauration, audit indépendant |
| FIN09 | BLOCKED | Préprod `commit: unknown`, 129 commits de retard ; production déployée automatiquement depuis `main` | Préprod alignée, restauration prouvée, rollback testé, gel de `main` décidé par le propriétaire |

Intelligence C01 à C04 : PASS_LOCAL avec réponses de modèle scriptées. La validation avec un modèle réel et la comparaison avec Grok Bot restent REMAINING.
Aucune fusion, aucun déploiement et aucune dépense ne sont autorisés par cette mise à jour.
