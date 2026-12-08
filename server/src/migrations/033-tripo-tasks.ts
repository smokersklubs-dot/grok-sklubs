import type { DatabaseSync } from "node:sqlite";

/**
 * tripo_tasks: every Tripo multiview-to-model generation the owner prepared (tripo/store.ts, tripo/service.ts) —
 * candidates are never deleted, so each model and its parameters stay on record. `request_hash` is the idempotency key
 * (views' file hashes + parameters); `doc` holds the full record as JSON (params, inputs, files, errors). No key or
 * confirmation token is ever stored in clear (the token only as a SHA-256).
 */
export function tripoTasks(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS tripo_tasks (
    id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, attempt INTEGER NOT NULL, character TEXT NOT NULL, mode TEXT NOT NULL,
    state TEXT NOT NULL, tripo_task_id TEXT, credits_consumed REAL, cost_amount REAL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, doc TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tripo_tasks_hash ON tripo_tasks(request_hash);
  CREATE INDEX IF NOT EXISTS tripo_tasks_state ON tripo_tasks(state);`);
}
