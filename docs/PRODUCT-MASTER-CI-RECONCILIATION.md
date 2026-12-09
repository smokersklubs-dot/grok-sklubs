# Product Master — CI reconciliation, 2026-12-09
Source PR #103 / release/product-master. Starting revision 01a10e9a828a64754b9b12c60b2116bc36d9d69b. The run 48362693936, server job 148514692875, reported 2496 pass / 11 fail / 2511 total. Android, mobile and web-browser passed on that historical revision. No claim about subsequent revisions.

## Published fixes
| Commit | Cause observed in server log | Change |
| --- | --- | --- |
| 6648a2f | test 645, strict-mode ambiguous geometry preview text | wait for the real #status element; retain text, canvas response, playback/reset and no-network/error assertions |
| 0352592 | test 2062, missing isolated DATA_DIR in creative-rapier-document.test.ts | create a temporary folder before dynamic import and remove inherited DB_PATH |
| e35a492 | tests 1030/1031/1033/1045 and hosted equivalents 1051/1052/1054/1066, unknown :format in isolation resolver | supply docx enum and assert exact non-revealing 400 for malformed own-report body; unauthenticated/email verification checks remain |
| 8d46b29 | test 933, actual CI workflow grew beyond 24 KB | separate 48 KB read-only workflow evidence allowance; writable blobs remain 24 KB, writable text total 40k characters, workflow evidence total 48k characters; workflow modifications still forbidden and masking unchanged |
| 4459959 | regression for workflow evidence | exercise oversized read-only evidence, rejection of a workflow edit, allowed ordinary file edit and rejection above the new bound |

These address the four observed root causes, not proof that all eleven tests now pass. The route sweep may reveal further missing parameters or permission failures after passing its earlier first failure. Do not skip tests or weaken isolation. Workflow evidence remains potentially sensitive: never include secrets in agent prompts, use existing masking and retain the independent reviewer.

## Resume
Read AGENTS.md where available and the candidate #145 docs/intelligence/MASTER-INTEGRATION-GATES.md. Verify latest SHA, run npm ci, typecheck, the four targeted server test files plus isolation-hosted, then full CI with the real browser and Docker requirements. Recheck size/i18n and data guard. No test execution claimed in this tranche; check GitHub Actions for the exact latest SHA. Keep all branch histories, resolve migration collision with candidate v1–40 intact (proposed Product Master v41–46, not allocated yet). No merge main, production deployment or paid provider call.
