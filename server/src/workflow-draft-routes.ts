/**
 * WF01 — authenticated draft CRUD and side-effect-free simulation endpoints.
 * Registered *after* the main routes.ts auth / origin / account-isolation middleware.
 * Never exposes public execution, connector credentials or approval bypasses.
 */
import type { Context, Hono } from "hono";
import type { UserRecord } from "./store.js";
import { WorkflowStorageError } from "./workflow-draft-store.js";
import { workflowDrafts as store, workflowEngine, workflowService } from "./workflow-runtime.js";
import { planWorkflowDraft } from "./workflow-preview.js";
import type { WorkflowDraft } from "./workflow-draft.js";

type E = { Variables: { user: UserRecord } };
function error(c: Context<E>, e: unknown) {
  if (e instanceof WorkflowStorageError) return c.json({ error: e.message }, e.status);
  if (e instanceof Error && (e.message.includes("Workflow") || e.message.includes("trigger") || e.message.includes("node")))
    return c.json({ error: e.message }, 400);
  throw e;
}
async function requestJson(c: Context<E>): Promise<Record<string, unknown>> {
  const size = Number(c.req.header("content-length") || 0);
  if (!Number.isFinite(size) || size > 100_000) throw new WorkflowStorageError(413, "Request too large.");
  const data: unknown = await c.req.json().catch(() => undefined);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new WorkflowStorageError(400, "JSON object required.");
  return data as Record<string, unknown>;
}
export function registerWorkflowDraftRoutes(api: Hono<E>) {
  api.get("/workflow-drafts", c => c.json({ drafts: store.list(c.get("user").id) }));
  api.get("/workflow-drafts/:id", c => {
    const found = store.get(c.get("user").id, c.req.param("id"));
    return found ? c.json({ item: found }) : c.json({ error: "Workflow not found." }, 404);
  });
  api.post("/workflow-drafts", async c => {
    try {
      const raw = await requestJson(c);
      // The session owner wins; caller cannot choose which account owns a workflow.
      const ownerId = c.get("user").id;
      return c.json({ item: store.create(ownerId, { ...raw, ownerId }) }, 201);
    } catch (e) { return error(c, e); }
  });
  api.put("/workflow-drafts/:id", async c => {
    try {
      const ownerId = c.get("user").id;
      // Someone else's draft (or none) is not found, whatever the body says: 404 before any check of the body.
      if (!store.get(ownerId, c.req.param("id"))) return c.json({ error: "Workflow not found." }, 404);
      const payload = await requestJson(c);
      const raw = payload.draft;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new WorkflowStorageError(400, "Draft object required.");
      const expectedRevision = payload.expectedRevision;
      if (typeof expectedRevision !== "number") throw new WorkflowStorageError(400, "Expected revision required.");
      const item = store.update(ownerId, c.req.param("id"), expectedRevision, { ...raw, ownerId });
      // WF02: an edit revokes the approvals pending for this workflow (they were given for the previous version).
      const revoked = workflowEngine.revokeForWorkflow(ownerId, item.draft.id);
      return c.json({ item, revoked });
    } catch (e) { return error(c, e); }
  });
  api.delete("/workflow-drafts/:id", c => {
    try {
      if (!store.get(c.get("user").id, c.req.param("id"))) return c.json({ error: "Workflow not found." }, 404);
      const expected = Number(c.req.query("revision"));
      if (!Number.isSafeInteger(expected) || expected < 1) throw new WorkflowStorageError(400, "Expected revision required.");
      store.remove(c.get("user").id, c.req.param("id"), expected);
      workflowEngine.revokeForWorkflow(c.get("user").id, c.req.param("id"));
      workflowService.deactivate(c.get("user").id, c.req.param("id"));
      return c.json({ removed: true });
    } catch (e) { return error(c, e); }
  });
  api.get("/workflow-drafts/:id/history", c => {
    const ownerId = c.get("user").id;
    const id = c.req.param("id");
    if (!store.get(ownerId, id)) return c.json({ error: "Workflow not found." }, 404);
    return c.json({ history: store.history(ownerId, id) });
  });
  api.post("/workflow-drafts/:id/preview", c => {
    try {
      const item = store.get(c.get("user").id, c.req.param("id"));
      if (!item) return c.json({ error: "Workflow not found." }, 404);
      const preview = planWorkflowDraft(item.draft as WorkflowDraft, c.get("user").id);
      return c.json({ preview, revision: item.revision });
    } catch (e) { return error(c, e); }
  });
}
