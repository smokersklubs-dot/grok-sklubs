# CM07.1 — Distributed Creative Computing Engine

Status: routing policy and unit tests only; not wired to live services, not deployed.
Base: release/product-master. Existing creative-job-runner, creative-job-state, creative-job-store and delivery modules are preserved. The current runner is Comfy-specific; do not broaden its protocol by pretending NeDO or Blender is Comfy. Reuse its ownership, state transitions and reconciliation principles through separate versioned adapters, not a second global orchestrator.

## Architecture
Browser (Three.js/WebGL/WebGPU) -> existing orchestrator -> bounded Linux CPU pool -> qualified optional GPU pool. Selection is capability-specific: NeDO CUDA cannot fall back to CPU; an approximate Blender cloth simulation is a different operation and needs an explicit choice. NeDO WebGPU is an unqualified candidate until actual implementation, licensing, numerical parity, browser compatibility, VRAM and output tests pass. No dependency on owner's PC for public service. Browser compute is opt-in and private to authenticated session; no third-party tenant tasks on client GPUs.

## Integration contracts (not actual APIs)
- Existing orchestrator authenticates tenant and loads operation from an allowlist; no model-supplied tenant or worker identity. It owns persistent queue, retries, cancellation and result state.
- Resource Guardian: translate current real health and CPU admission into guardian facts; respect reserved resources for existing websites and interactive inference; unavailable => server candidates fail closed. Acquire/release real atomic CPU/RAM/storage budgets before launch.
- Power Manager: translate real availability/power admission for registered GPU workers; unavailable => no GPU dispatch. Enforce worker-specific GPU/VRAM quota and lease expiry. No paid API without separate owner approval; current policy disallows paid workers entirely.
- Worker registry: authenticated machine identity, operator-approved capabilities, version/hash, license review, heartbeat, isolation, benchmark report, capacity and production qualification. Personal machines remain private by default. Register worker via outbound mutually authenticated connection; no public Docker socket, shell endpoint or arbitrary URL.
- AdmissionFacts are a trusted server snapshot, not client JSON and not an execution token. selectCreativeCompute returns a candidate only. Before dispatch re-check authorization and acquire an atomic lease for tenant quota, resources and worker capacity. Browser dispatch also uses per-session admission. Missing adapters => no production execution.
- Persistent tenant-scoped jobs/artifacts: use verified principal on every read/write; transactional queue claims (e.g. existing persistence with compare-and-swap), idempotency keys, fair scheduling, bounded retries, lease fencing, cancellation reconciliation. No cross-tenant artifact reuse; signed short-lived downloads; no client GPU result trusted without server-side validation. Private SKLUBS data must not enter any collective memory, scanner or cross-tenant cache.
- Linux worker: separate non-root container, no host mounts or privileged mode, cgroups CPU/memory/PIDs/time, isolated filesystem, default-deny network, pinned reviewed Blender/Godot versions. Only vetted operations/parameters; no arbitrary generated Python or shell on host. Keep preview and interactive requests separate from batch jobs.
- Coolify: keep all control services and queue on current VPS; start with disabled feature flag, no GPU assumed, CPU worker sandbox separate with measured limits. GPU worker optional when qualified, not purchased by this change.

## Qualification gates
CM07.1 policy and tests; CM07.2 inspect actual Guardian/Power Manager/orchestrator source and implement authenticated adapters with fail-closed tests; CM07.3 transactional queue, fairness, quotas, cancellation and isolation; CM07.4 Blender headless and Godot CPU worker; CM07.5 WebGPU real device qualification and NeDO CUDA worker; CM07.6 authenticated conversation integration and artifact delivery; CM07.7 staged load/soak tests (1, 5, 10, 25 simultaneous jobs, stop if existing latency or safety budget breached), restart/recovery and penetration tests, measured limits and rollback. Do not claim thousands of concurrent users before evidence. No automatic deployment or paid resources.

Run unit tests from server: npx tsx --test test/creative-compute-policy.test.ts
Then full server typecheck and test suite. No live integration until actual service contracts and deployment environment are verified.
