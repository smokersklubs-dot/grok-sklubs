// Manually verified GitHub Actions snapshot, 2026-12-08. Not live status or provider attestation.
export const benchmarkEvidenceDate = "2026-12-08";
export const benchmarkEvidence = [
  {
    "id": "promptfoo",
    "label": "Promptfoo",
    "mode": "synthetic",
    "status": "passed",
    "runId": 48065928898,
    "revision": "4c7c7890a1028c856c1d19655a5693ead38ff8eb",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "harbor",
    "label": "Harbor",
    "mode": "synthetic",
    "status": "passed",
    "runId": 48081604112,
    "revision": "6e01c83cfe5aa985bdf354505be4035f242bec04",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "memory",
    "label": "LongMemEval-inspired native tests",
    "mode": "native-scripted",
    "status": "passed",
    "runId": 48076728133,
    "revision": "38f99d9516efe694ce5ce04d336649af313bc6dd",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "advanced-memory",
    "label": "Advanced memory native tests",
    "mode": "native-scripted",
    "status": "passed",
    "runId": 48076728133,
    "revision": "38f99d9516efe694ce5ce04d336649af313bc6dd",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "computer",
    "label": "Computer/browser native tests",
    "mode": "native-scripted",
    "status": "passed",
    "runId": 48076728133,
    "revision": "38f99d9516efe694ce5ce04d336649af313bc6dd",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "behavior",
    "label": "Behavioral scenarios",
    "mode": "native-scripted",
    "status": "not-run",
    "runId": null,
    "revision": null,
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "security",
    "label": "Account isolation",
    "mode": "native-scripted",
    "status": "pending",
    "runId": 48082646040,
    "revision": "08ff26f835c3d9d776bf5e827234e68410d01b5f",
    "score": null,
    "costUsd": null,
    "latencyMs": null
  },
  {
    "id": "real-models",
    "label": "Real model benchmark",
    "mode": "live",
    "status": "not-run",
    "runId": null,
    "revision": null,
    "score": null,
    "costUsd": null,
    "latencyMs": null
  }
] as const;
export const benchmarkRunUrl = (runId: number) => "https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/" + runId;
