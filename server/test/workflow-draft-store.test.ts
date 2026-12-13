import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createWorkflowDraftStore, WorkflowStorageError } from "../src/workflow-draft-store.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";

const draft = (ownerId = "owner_1"): WorkflowDraft => ({
  id: "workflow_1", ownerId, version: 1, status: "draft",
  nodes: [{ id: "start", kind: "trigger", label: "Daily" }, { id: "approve", kind: "approval", label: "Confirm" }],
  edges: [{ id: "edge_1", source: "start", target: "approve" }],
});
function database() { const db = new DatabaseSync(":memory:"); db.exec("PRAGMA foreign_keys=ON;"); return db; }

test("WF01.2: create/read/list persistent draft with revision 1", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    const created = store.create("owner_1", draft());
    assert.equal(created.revision, 1);
    assert.deepEqual(store.get("owner_1", "workflow_1")?.draft, draft());
    assert.equal(store.list("owner_1").length, 1);
    assert.equal(store.history("owner_1", "workflow_1").length, 1);
  } finally { db.close(); }
});

test("WF01.2: cross-tenant read/write/delete does not reveal the draft", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    store.create("owner_1", draft());
    assert.equal(store.get("owner_2", "workflow_1"), null);
    assert.deepEqual(store.list("owner_2"), []);
    assert.deepEqual(store.history("owner_2", "workflow_1"), []);
    assert.throws(() => store.update("owner_2", "workflow_1", 1, draft("owner_2")), (e: unknown) => e instanceof WorkflowStorageError && e.status === 404);
    assert.throws(() => store.remove("owner_2", "workflow_1", 1), (e: unknown) => e instanceof WorkflowStorageError && e.status === 404);
    assert.equal(store.get("owner_1", "workflow_1")?.revision, 1);
  } finally { db.close(); }
});

test("WF01.2: optimistic revision conflict protects newer content", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    store.create("owner_1", draft());
    const changed = draft(); changed.nodes[1]!.label = "Approved by owner";
    assert.equal(store.update("owner_1", changed.id, 1, changed).revision, 2);
    assert.throws(() => store.update("owner_1", changed.id, 1, draft()), (e: unknown) => e instanceof WorkflowStorageError && e.status === 409);
    assert.equal(store.get("owner_1", changed.id)?.draft.nodes[1]?.label, "Approved by owner");
    assert.deepEqual(store.history("owner_1", changed.id).map(h => h.revision), [2, 1]);
  } finally { db.close(); }
});

test("WF01.2: rejects activation, cycles, owner spoofing and duplicate IDs", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    assert.throws(() => store.create("owner_1", { ...draft(), status: "active" }));
    const cycle = draft(); cycle.edges.push({ id: "edge_2", source: "approve", target: "start" });
    assert.throws(() => store.create("owner_1", cycle));
    assert.throws(() => store.create("owner_2", draft()), (e: unknown) => e instanceof WorkflowStorageError && e.status === 404);
    store.create("owner_1", draft());
    assert.throws(() => store.create("owner_1", draft()), (e: unknown) => e instanceof WorkflowStorageError && e.status === 409);
  } finally { db.close(); }
});

test("WF01.2: revision history is removed with owner-scoped deletion", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    store.create("owner_1", draft());
    assert.throws(() => store.remove("owner_1", "workflow_1", 2), (e: unknown) => e instanceof WorkflowStorageError && e.status === 409);
    store.remove("owner_1", "workflow_1", 1);
    assert.equal(store.get("owner_1", "workflow_1"), null);
    assert.deepEqual(store.history("owner_1", "workflow_1"), []);
    const count = db.prepare("SELECT COUNT(*) AS n FROM workflow_draft_revisions").get() as { n: number };
    assert.equal(count.n, 0);
  } finally { db.close(); }
});

test("WF01.2: survives database close and re-open", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "wf01-"));
  const file = path.join(dir, "drafts.sqlite");
  try {
    const first = new DatabaseSync(file);
    first.exec("PRAGMA foreign_keys=ON;");
    createWorkflowDraftStore(first).create("owner_1", draft());
    first.close();
    const second = new DatabaseSync(file);
    second.exec("PRAGMA foreign_keys=ON;");
    try {
      assert.equal(createWorkflowDraftStore(second).get("owner_1", "workflow_1")?.revision, 1);
    } finally { second.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("WF01.2: rejects oversized payload before writing", () => {
  const db = database();
  try {
    const store = createWorkflowDraftStore(db);
    const tooBig = draft();
    tooBig.nodes[0]!.config = { huge: "x".repeat(70_000) };
    assert.throws(() => store.create("owner_1", tooBig), (e: unknown) => e instanceof WorkflowStorageError && e.status === 413);
    assert.equal(store.list("owner_1").length, 0);
  } finally { db.close(); }
});
