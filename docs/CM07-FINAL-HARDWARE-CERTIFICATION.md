# CM07 — final hardware certification handoff

Baseline Grok 98e6fb11a4672595b064a5cd651edb405753e4c9, Contabo 085a0183670a30724439eb43ca2da9f97cb96beb. Recheck exact current heads and use clean checkouts; never infer that a newer commit has inherited green CI. No main merge, production activation, paid service or personal GPU exposure. This handoff is not a certificate.

## Stage 0 — read-only physical inventory

On each explicitly authorized Linux machine, run from a clean checkout:
```sh
git rev-parse HEAD
git status --porcelain
python3 docs/cm07-hardware-preflight.py --role owner-pc --source-sha "$(git rev-parse HEAD)"
```
For Contabo use --role contabo, optionally --worker-root with the actual operator-provisioned staging mount. Never supply customer directories. Collect only technical JSON; compare declared SHA with actual checked-out source independently. Windows/WSL are not equivalent to a qualified native Linux worker. No hostname, IP, tokens, UUIDs, model contents, customer data or SKLUBS data in evidence. nvidia-smi observation is not GPU reservation, VRAM enforcement or solver qualification. Do not stop or change existing Qwen/Coolify services.

## Stage 1 — isolated cross-repository runtime

On a separate authorized Linux test environment with Docker already installed, independently check exact Grok and Contabo SHAs and clean trees. Build the candidate image using existing Dockerfile only in that isolated environment. Verify immutable image ID. Execute the existing qualify_central_binding.py using the checked-out Contabo power directory on PYTHONPATH; this requires root and creates only temporary local sockets/DB, synthetic telemetry, optionally a real Docker worker. Never use live authority DB, live socket or live Power snapshot. Command template (paths are operator-supplied):
```sh
sudo env PYTHONPATH=/absolute/path/to/contabo/power python3 server/creative-worker/qualify_central_binding.py --qualification --image-id sha256:EXACT_64_HEX_IMAGE_ID
```
Evidence: actual central acquire/renew/release, independent stopped container proof, verified manifest and every artifact hash. Separate from current application-level delivery regression with simulated service replies. Complete private delivery must use real broker and authority, real generated output and real scoped library receipt in the same execution, plus denial of a second account and idempotent replay. Do not report the separate tests as this proof.

## Stage 2 — permanent storage

Require the dedicated root-private XFS mount with prjquota, independent kernel enforcement and block/inode EDQUOT evidence, persistence across unmount/remount of a disposable test image. Follow the existing Linux CI recipe, not against production disks. Test job-directory isolation, aggregate accounting across projects, retained replicas, and restore of both quota registry and queue journal. No disk formatting, mounts, reclamation or migration on the live host without separate explicit operator approval. Current per-job XFS caps do not prove physical per-tenant aggregate limits for all delivered replicas.

## Stage 3 — distributed execution and safe failover

Code blocker: runtime is currently fixed to contabo-linux and its local Unix broker. Registry session generation and central per-machine accounting are not a remote execution channel. Do not expose Docker over TCP or connect arbitrary worker addresses from chat. Complete a trusted operator-provisioned authenticated remote broker transport, exact machine/session/lease binding, independent local watchdog and stopped-state proof. Then qualify two actual machines: A executes fixed synthetic job, B is standby; simulate A loss only in staging. Observe lease remains held until independently confirmed stopped, no duplicate execution or stale-session revival. B may take a new job only after its own admission. Retrying interrupted work requires explicit reviewed replay/checkpoint rules; do not treat a lost connection as stop. Test failure and recovery twice, retain monotonic event timings and exact non-secret job identifiers. No automatic replay of ambiguous work.

## Stage 4 — GPU/NeDO

CPU-only registry and broker intentionally reject GPU and VRAM requests. Personal GPU remains owner-only; never allow public tenant workloads there. Confirm actual GPU and free VRAM with preflight. Use the existing nedo_cuda_smoke.py in a dedicated offline container with exact upstream source revision, reviewed dependencies and independently approved checkpoint SHA256; enforce time and resource limits externally. No install or download in this step without separate approval. Record solver output shape, finite positions, movement and actual peak VRAM from independent device observations; prove GPU identity and cleanup. CUDA allocator observations are not a hard multi-tenant VRAM quota. Keep unqualified engines disabled.

## Stage 5 — Contabo load and release gates

Read-only inventory is permitted; running any load on the real VPS requires separately approved staging isolation and maintenance limits. Establish baseline of neighboring application health/latency and Qwen throughput, reserve floor, disk free space. Start with one bounded 1 CPU/2 GiB synthetic worker only after approved capacity >0; stop if Guardian no longer green, telemetry stale, reserve compromised or service latency degrades beyond approved baseline. Never increase Qwen limits or run saturation tests on production. Verify real central telemetry, no double reservation, stop and private delivery. A Coolify release requires versioned image, exact SHA, backup/restore proof, secret injection outside Git, restricted sockets, rollback and owner approval. Do not merge or deploy. Preserve evidence and report actual blockers; do not mark CM07 complete until all required gates pass on delivered versions.

## CI follow-up
Linux run 48425698743 on b9406373 failed the memory gate: actual 64 MiB limit, swap zero, exit 137, Docker OOMKilled false. XFS step had not run. The updated isolated test keeps a small supervisor alive, measures the exact live cgroup memory.events.local oom and oom_kill counters before/after a disposable bounded child allocation, requires both counters increase and actual child SIGKILL, and verifies supervisor exits normally. No retry or reliance on exit status alone. XFS step runs independently after a failed non-cancelled preceding step, without marking the job successful. Both still require new CI evidence.

## CS05.11.5 — correct XFS qualification without weakening the gate
Run 48427273888 failed in qualify_project_quota.py: Linux raised ENOSPC rather than EDQUOT. Linux XFS project quotas can intentionally return ENOSPC (kernel xfs_trans_dquot.c, https://linux.googlesource.com/linux/kernel/git/torvalds/linux/+/36ae1c45b2cede43ab2fc679b450060bbf119f1b/fs/xfs/xfs_trans_dquot.c). Do not treat ENOSPC alone as proof. Updated qualification accepts either errno only with independent verified hard limits, usage near the relevant limit, >=80 MiB and >=1100 inodes globally free on root, and a positive write in a separate project as the same unprivileged UID after each denial. Recheck quotas/counters and control files after remount. Increase disposable CI loop image to 1 GiB (no production disk modification). 4/4 local Python unit tests of evidence validation passed; exact helper blob fcc483406524a88541e92e1c428df6265708c688 and test a5010787c9afd359060946b0de9516e43798c959. No actual XFS mount or kernel qualification in this intervention; CI must pass. CPU throttling, kernel OOM kill, real container stop and synthetic local broker evidence in prior run were positive, not physical owner-machine or production certification. No new dependency, deployment or merge.
