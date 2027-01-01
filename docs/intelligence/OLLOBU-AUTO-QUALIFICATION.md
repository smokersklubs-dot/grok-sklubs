# Conversation Auto — qualification gate (2026-12-29)

Auto is a separate model selection, independent of automatic reasoning effort. It is an opt-in per conversation, not a change to the bot default. Ordinary owner text requests may use a private model only if its exact alias is currently advertised, recognized and permitted, and has a fresh, complete benchmark run for that difficulty. No prompt is sent by the preflight. Existing defaults, subscription engines, attachments, skills, shared/API/automated work and continuations retain their existing routing. If inventory or benchmark access is missing, the configured bot model is retained; the bot's existing backup and cost policies remain in force. Auto neither introduces nor ranks paid alternatives.

The read-only registry path is `GET /v1/bench/results?suite=ollobu-auto-v1`. Record only actual measurements from the private engine: suite `ollobu-auto-v1`, method `conversation`, level `easy`, `normal` or `hard`, exact served alias, distinct mission IDs, run ID, outcome, exact deterministic comparison, elapsed seconds, tokens. At least five distinct cases per alias/level, all completed, ≥90% exact (100% easy), within seven days. The latest run must qualify. Do not inject synthetic fixture results into this registry. Cost per message is zero for the self-hosted private provider, not a claim that hosting is free. Rank easy by median elapsed time and other classes by accuracy first.

## Actual preproduction diagnostics — 2026-12-29 18:39–18:43 UTC

Read-only checks on the authorized Coolify VPS:
- 12 vCPU, 47 GiB RAM (30 GiB available at inspection); disk 290 GiB / 267 GiB used, 23 GiB free (93%).
- Preproduction app healthy; gateway and tunnel running. App release candidate 99f48c5; no QWEN_GATEWAY or CONTABO_ORCHESTRATOR connection variables in the app environment.
- Shared orchestrator 0.9.11 running, but its configured inference gateway DNS resolution failed. GPU status URL configured; authenticated read timed out. Physical GPU is not qualified.
- A separate isolated DISTIL worker did advertise exact alias `venus` through authenticated /v1/models, with trained context metadata 1,048,576, but process serving context was 4,096 and 4 CPU threads. Both GGUF shards were present (13.78 + 10.73 GiB). Health OK; its one inference slot was occupied. No new generation submitted to avoid interfering with the active 252-case campaign.
- Do not interpret that discovery as an Ollobu-connected alias. The shared orchestrator did not advertise it; Qwen4 and Muse were not independently observed as live in this inspection. No production config, access settings, container or existing campaign was modified.

Before declaring all phases green: connect a dedicated authorized preproduction model gateway using approved configuration; collect true measurements, qualify the GPU via its existing private status endpoint and synthetic owner-only jobs, exercise PC-off fallback, run multi-companion pause/resume/stop and physical clients. Do not expose ports or send private workspace data to the PC.

## Follow-up — 2026-12-29 19:06–19:14 UTC

The original CPU pilot reports no active engine; its historical 9B files are reported absent. The shared orchestrator's configured gateway is not resolvable; the old test app service exposes 3000/tcp, not the inference gateway. The two private RTX tunnel listeners are absent. The existing Windows scheduled task is `SKLUBOT GPU node` (see Contabo bench/gpu/gpu_node_install.ps1); starting it on the authorized Windows session is required if it is installed. No new public ports, key changes, model restore or deployment performed. The sole DISTIL Venus slot remains occupied.

The exact observed alias `venus` is now recognized as a private model candidate with a conservative **4096-token serving ceiling**, not the 1M trained context. Selection still requires an authenticated inventory from the configured Ollobu gateway; the isolated DISTIL worker is not that gateway. The previously configured CPU model aliases are not restored by this code. Muse remains unverified (no alias guessed).

## Revised qualification manifest

The original arithmetic-only set is superseded by an exact manifest of 15 synthetic cases (five per difficulty), covering extraction, classification, structured data, code tracing, reconciliation, permissions, dependencies and scheduling. The registry suite name remains stable for existing read permissions; revised case IDs end in `-v2`. Old arithmetic-only rows cannot qualify. A started incomplete run is recorded only with its actually executed results and blocks older qualifications for that alias; no fabricated results for unexecuted cases. The revised tests still evaluate deterministic text tasks, not broad real-world model quality or native GPU performance.

## Interrupted campaigns and concurrent model selections

- The private qualification script requires an array of exact aliases and an idle engine at every inventory probe. An inventory outage after the first result stops the run. With `--record`, it submits only measured cases and checks the receipt. An incomplete report exits with status 2. A registry write failure exits with status 1 and must be investigated before relying on the registry.
- A malformed recent result for the requested suite and method invalidates that alias instead of revealing an older pass. Other aliases remain eligible. A valid newer run can supersede an invalid dated result. A result without a valid timestamp remains unorderable and blocks the alias while present.
- The owner web composer serializes model selections on the existing generation-scoped conversation PATCH endpoint. A late initial GET cannot overwrite a confirmed choice. A closed conversation cannot update another conversation's header.

No schema, credential or deployment changes. Reverting this change restores the prior selection and qualification behavior. Local regression fixtures exercise interrupted inventory and concurrent saves without making model calls. Physical devices, VPS inventory, GPU and live inference still require independent evidence.

## Scope decision — 2026-12-31 (supersedes earlier PC/GPU action items)

The owner removed the personal RTX 4060 and its Windows tunnel from the acceptance scope. Do not request, reconnect, restart, test or wait for that PC; do not send SKLUBS/MEKO private data to it. Its physical qualification is **out of scope and not passed**. Keep generic GPU routing and its telemetry, freshness, admission and privacy guards optional; no model may be selected merely because a generic GPU path exists.

The earlier 2026-12-29 PC/tunnel action items above are retained as historical diagnostics only and are not current actions or release blockers. Current Auto eligibility remains strict: exact alias must be advertised by the authorized Ollobu-connected engine, permitted by policy, and have a complete, fresh, real benchmark meeting the thresholds above. The isolated DISTIL `venus` observation is not an Ollobu inventory and is not eligible. No paid model or paid API may be introduced to fill a gap. Free external compute is eligible only after explicit authorization, privacy isolation, and real qualification; no private SKLUBS/MEKO material may be sent to a personal device or unapproved external service.

No new inference, benchmark, VPS workload, device test, purchase, merge or deployment is authorized by this documentation update.
