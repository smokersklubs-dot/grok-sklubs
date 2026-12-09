import type { DatabaseSync } from "node:sqlite";

/**
 * WF02 Workflow Studio — persistent execution (workflow-engine.ts). Only new tables: nothing existing is read or changed.
 * Owner-scoped everywhere (owner_id); removing the account removes its runs, steps, approvals and activations.
 *
 *  - workflow_activations: draft ≠ active. A row exists only after the owner's explicit « Activer »; it pins the
 *    revision that runs, its trigger (type + config snapshot) and, for a webhook, an unguessable token.
 *  - workflow_runs: one execution, with a frozen copy of the graph it runs (graph_json), its state, lease (one worker at a
 *    time), idempotency key (a schedule slot or a webhook delivery never makes two runs), cost and duration.
 *  - workflow_steps: one row per node execution (step_key = node id, or node@loop:i inside a loop body), its own
 *    idempotency key, attempts, backoff, redacted input / output and logs.
 *  - workflow_approvals: a human decision bound to run + node + step + payload hash + workflow revision. Editing the
 *    workflow revokes the pending ones.
 *  - workflow_effects: the outbox of outside effects, keyed by the step's idempotency key: a replay reuses the recorded
 *    result instead of acting twice; an effect started but never recorded is « uncertain » and never retried blindly.
 *  - workflow_trigger_state: per-activation cursor (last schedule slot, last mail seen, folder snapshot).
 */
export function workflowRuns(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS workflow_activations (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workflow_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    trigger_type TEXT NOT NULL,
    trigger_json TEXT NOT NULL,
    graph_json TEXT NOT NULL,
    webhook_token TEXT UNIQUE,
    activated_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, workflow_id)
  );
  CREATE TABLE IF NOT EXISTS workflow_trigger_state (
    owner_id TEXT NOT NULL, workflow_id TEXT NOT NULL, state_json TEXT NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, workflow_id),
    FOREIGN KEY (owner_id, workflow_id) REFERENCES workflow_activations(owner_id, workflow_id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS workflow_runs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workflow_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    graph_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','waiting_approval','paused','retrying','completed','failed','cancelled')),
    trigger_type TEXT NOT NULL,
    trigger_json TEXT NOT NULL DEFAULT '{}',
    idempotency_key TEXT NOT NULL,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    lease_owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
    wake_at INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    report_json TEXT,
    cost_usd REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER, updated_at INTEGER NOT NULL,
    UNIQUE (owner_id, workflow_id, idempotency_key)
  );
  CREATE INDEX IF NOT EXISTS workflow_runs_owner ON workflow_runs(owner_id, created_at);
  CREATE INDEX IF NOT EXISTS workflow_runs_due ON workflow_runs(status, wake_at);
  CREATE TABLE IF NOT EXISTS workflow_steps (
    run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
    step_key TEXT NOT NULL,
    node_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','waiting_approval','sleeping','retrying','completed','failed','skipped','cancelled')),
    handles_json TEXT NOT NULL DEFAULT '[]',
    attempt INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL DEFAULT 0,
    idempotency_key TEXT NOT NULL UNIQUE,
    input_json TEXT, output_json TEXT, logs_json TEXT NOT NULL DEFAULT '[]',
    error TEXT NOT NULL DEFAULT '',
    cost_usd REAL NOT NULL DEFAULT 0,
    started_at INTEGER, finished_at INTEGER,
    PRIMARY KEY (run_id, step_key)
  );
  CREATE TABLE IF NOT EXISTS workflow_approvals (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
    workflow_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    node_id TEXT NOT NULL,
    step_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','revoked','expired')),
    created_at INTEGER NOT NULL, decided_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS workflow_approvals_owner ON workflow_approvals(owner_id, status);
  CREATE INDEX IF NOT EXISTS workflow_approvals_run ON workflow_approvals(run_id, step_key);
  CREATE TABLE IF NOT EXISTS workflow_effects (
    idempotency_key TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK (state IN ('started','done')),
    output_json TEXT,
    created_at INTEGER NOT NULL, done_at INTEGER
  );`);
}
