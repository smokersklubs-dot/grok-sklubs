/**
 * WF01.2 — versioned, tenant-scoped persistent DRAFT storage.
 * Deliberately standalone: no scheduler, connector, publishing, or agent execution.
 * The caller MUST supply the authenticated user ID (never accept it from a request body).
 */
import type { DatabaseSync } from "node:sqlite";
import { assertWorkflowOwner, validateWorkflowDraft, type WorkflowDraft } from "./workflow-draft.js";
import { rollback } from "./sqltx.js";

export class WorkflowStorageError extends Error {
  constructor(public readonly status: 400 | 404 | 409 | 413, message: string) { super(message); }
}
export type StoredWorkflowDraft = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
export type WorkflowRevision = { revision: number; savedAt: number; draft: WorkflowDraft };
const MAX_JSON_BYTES = 64 * 1024;
const MAX_DRAFTS_PER_OWNER = 100;
const MAX_HISTORY = 30;

type Database = Pick<DatabaseSync, "exec" | "prepare">;
type WorkflowRow = { id: string; owner_id: string; revision: number; json: string; created_at: number; updated_at: number };
type RevisionRow = { revision: number; saved_at: number; json: string };

export function createWorkflowDraftStore(db: Database) {
  // Initialization is explicit: importing this module does not alter production storage.
  db.exec(`CREATE TABLE IF NOT EXISTS workflow_drafts (
    id TEXT NOT NULL, owner_id TEXT NOT NULL, revision INTEGER NOT NULL,
    json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, id)
  );
  CREATE INDEX IF NOT EXISTS workflow_drafts_owner ON workflow_drafts(owner_id, updated_at);
  CREATE TABLE IF NOT EXISTS workflow_draft_revisions (
    owner_id TEXT NOT NULL, draft_id TEXT NOT NULL, revision INTEGER NOT NULL,
    json TEXT NOT NULL, saved_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, draft_id, revision),
    FOREIGN KEY (owner_id, draft_id) REFERENCES workflow_drafts(owner_id, id) ON DELETE CASCADE
  );`);
  function transaction<T>(callback: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try { const result = callback(); db.exec("COMMIT"); return result; }
    catch (error) { rollback(db); throw error; }
  }
  const parse = (r: WorkflowRow): StoredWorkflowDraft => ({
    draft: JSON.parse(r.json) as WorkflowDraft,
    revision: r.revision, createdAt: r.created_at, updatedAt: r.updated_at,
  });
  const owned = (userId: string, id: string): WorkflowRow | undefined =>
    db.prepare("SELECT * FROM workflow_drafts WHERE owner_id = ? AND id = ?").get(userId, id) as WorkflowRow | undefined;
  function prepare(userId: string, input: unknown): { draft: WorkflowDraft; json: string } {
    if (!userId || typeof userId !== "string") throw new WorkflowStorageError(400, "Authenticated owner is required.");
    const result = validateWorkflowDraft(input);
    if (!result.ok) throw new WorkflowStorageError(400, result.errors.join("; "));
    const draft = input as WorkflowDraft;
    try { assertWorkflowOwner(draft, userId); }
    catch { throw new WorkflowStorageError(404, "Workflow not found."); }
    // Normalize input, cap payload and deny non-JSON values (functions, cycles, etc.).
    let json: string;
    try { json = JSON.stringify(draft); } catch { throw new WorkflowStorageError(400, "Workflow must be JSON serializable."); }
    if (!json || Buffer.byteLength(json, "utf8") > MAX_JSON_BYTES) throw new WorkflowStorageError(413, "Workflow exceeds 64 KiB.");
    return { draft, json };
  }
  function insertRevision(owner: string, id: string, revision: number, json: string, savedAt: number) {
    db.prepare("INSERT INTO workflow_draft_revisions (owner_id, draft_id, revision, json, saved_at) VALUES (?, ?, ?, ?, ?)")
      .run(owner, id, revision, json, savedAt);
    db.prepare(`DELETE FROM workflow_draft_revisions
      WHERE owner_id = ? AND draft_id = ? AND revision NOT IN (
        SELECT revision FROM workflow_draft_revisions
        WHERE owner_id = ? AND draft_id = ? ORDER BY revision DESC LIMIT ?)`)
      .run(owner, id, owner, id, MAX_HISTORY);
  }
  return {
    create(userId: string, input: unknown): StoredWorkflowDraft {
      const { draft, json } = prepare(userId, input);
      return transaction(() => {
        if (owned(userId, draft.id)) throw new WorkflowStorageError(409, "Workflow ID already exists.");
        const count = db.prepare("SELECT COUNT(*) AS count FROM workflow_drafts WHERE owner_id = ?").get(userId) as { count: number };
        if (count.count >= MAX_DRAFTS_PER_OWNER) throw new WorkflowStorageError(409, "Workflow draft limit reached.");
        const at = Date.now();
        db.prepare("INSERT INTO workflow_drafts (id, owner_id, revision, json, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)")
          .run(draft.id, userId, json, at, at);
        insertRevision(userId, draft.id, 1, json, at);
        return parse(owned(userId, draft.id)!);
      });
    },
    get(userId: string, id: string): StoredWorkflowDraft | null {
      const row = owned(userId, id);
      return row ? parse(row) : null;
    },
    list(userId: string): StoredWorkflowDraft[] {
      return (db.prepare("SELECT * FROM workflow_drafts WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?")
        .all(userId, MAX_DRAFTS_PER_OWNER) as WorkflowRow[]).map(parse);
    },
    update(userId: string, id: string, expectedRevision: number, input: unknown): StoredWorkflowDraft {
      const { draft, json } = prepare(userId, input);
      if (draft.id !== id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
        throw new WorkflowStorageError(400, "Invalid workflow ID or expected revision.");
      return transaction(() => {
        const previous = owned(userId, id);
        if (!previous) throw new WorkflowStorageError(404, "Workflow not found.");
        if (previous.revision !== expectedRevision) throw new WorkflowStorageError(409, "Workflow changed; reload before saving.");
        const at = Date.now();
        const next = expectedRevision + 1;
        db.prepare("UPDATE workflow_drafts SET revision = ?, json = ?, updated_at = ? WHERE owner_id = ? AND id = ? AND revision = ?")
          .run(next, json, at, userId, id, expectedRevision);
        insertRevision(userId, id, next, json, at);
        return parse(owned(userId, id)!);
      });
    },
    history(userId: string, id: string): WorkflowRevision[] {
      if (!owned(userId, id)) return [];
      return (db.prepare("SELECT revision, saved_at, json FROM workflow_draft_revisions WHERE owner_id = ? AND draft_id = ? ORDER BY revision DESC LIMIT ?")
        .all(userId, id, MAX_HISTORY) as RevisionRow[]).map(r => ({
          revision: r.revision, savedAt: r.saved_at, draft: JSON.parse(r.json) as WorkflowDraft,
        }));
    },
    remove(userId: string, id: string, expectedRevision: number): void {
      transaction(() => {
        const row = owned(userId, id);
        if (!row) throw new WorkflowStorageError(404, "Workflow not found.");
        if (row.revision !== expectedRevision) throw new WorkflowStorageError(409, "Workflow changed; reload before deleting.");
        db.prepare("DELETE FROM workflow_drafts WHERE owner_id = ? AND id = ?").run(userId, id);
      });
    },
  };
}
