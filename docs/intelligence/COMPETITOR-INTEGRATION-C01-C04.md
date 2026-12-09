# C01–C04 — integration tranche 1
Source registry (upstream blobs fetched 2026-12-09; license texts preserved):
- server/src/competitor/vendor/orca/reply-subject.ts: https://github.com/stablyai/orca/blob/c77868c49c3e0d55e24126f9556fe031c5d95e3f/src/shared/orchestration/mailbox/reply-subject.ts ; blob 9ef458580c68f1158968a40f79a86e1f8a437f93
- server/src/competitor/vendor/orca/LICENSE: https://github.com/stablyai/orca/blob/c77868c49c3e0d55e24126f9556fe031c5d95e3f/LICENSE ; blob fbf46fc17dacb1f65e03e2b6290eb53ba94b149d
- server/src/competitor/vendor/openmausbot/local-vm-lease.ts: https://github.com/milind-soni/OpenMausBot/blob/92d78a9cc90cba9a47eed072765b8273f68e2226/server/local-vm-lease.ts ; blob 6bf36f4c3e39dd9d58a1bb47ff853f5253950d87
- server/src/competitor/vendor/openmausbot/LICENSE: https://github.com/milind-soni/OpenMausBot/blob/92d78a9cc90cba9a47eed072765b8273f68e2226/LICENSE ; blob d645695673349e3947e8e5ae42332d0ac3164cd7
- server/src/competitor/vendor/openmausbot/NOTICE: https://github.com/milind-soni/OpenMausBot/blob/92d78a9cc90cba9a47eed072765b8273f68e2226/NOTICE ; blob b97459a04735e0993a07180d62ddc59ee312ccb0
- server/src/competitor/vendor/openbot/jsonl.ts: https://github.com/nightly-labs/openbot/blob/v0.1.11/src/backend/jsonl.ts ; blob 2faf7a551136d748964c93a94c2e3e5bfa74ef42
- server/src/competitor/vendor/openbot/LICENSE: https://github.com/nightly-labs/openbot/blob/v0.1.11/LICENSE ; blob d645695673349e3947e8e5ae42332d0ac3164cd7
- server/src/competitor/vendor/openbot/NOTICE: https://github.com/nightly-labs/openbot/blob/v0.1.11/NOTICE ; blob f6a696260628cc9ed64fbaec709b26127b79d7b9
Only the JSONL file was adapted (validator injected, frame cap, redacted parse errors). The Orca and OpenMausBot helpers are unchanged. These helpers are isolated, not wired to production. The VM lease is process-local, not a distributed lock; do not wire until a persistent fencing implementation passes concurrent worker tests. OpenBot current PolyForm and Timon AGPL code are not copied. No enterprise code, brand assets or paid dependencies are imported.
## Headless client
Requires Node 22, existing server, scoped bot key in SKLUBOT_BOT_KEY and origin in SKLUBOT_URL. Run node scripts/sklubot-headless.mjs status, send <stable-id> <message>, wait <seq>, run <stable-id> <message>, task <stable-id> <objective>. A run returns JSON and exits 3 when human approval is needed, 4 on timeout. No automatic replay, no approval, no team access, no paid provider activation. Existing bot API is authoritative. Retain the same idempotency key for a retry within the server's 24h window. Never commit tokens.
## Qualification
npm run test -w server (existing CI); targeted: cd server && npx tsx --test test/competitor-integration.test.ts. No live calls in tests.
## Remaining
C01 independent workflow supervision and recovery; C02 isolated git worktrees/SSH/PTY, IDE panels; C03 persistent session integration and file transfers; C04 distributed leases, team templates delta, headless team control and avatar engine. Coordinate PR #118 resource scheduling, #104/#90 avatars and #98 OpenBot before merging. Existing privacy constraints remain: no private data exported or indexed without authorization. No production deployment until qualified.
