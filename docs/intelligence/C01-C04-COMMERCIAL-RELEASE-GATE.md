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
