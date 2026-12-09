/**
 * WF01 — authenticated draft CRUD and side-effect-free simulation endpoints.
 * Registered *after* the main routes.ts auth / origin / account-isolation middleware.
 * Never exposes public execution, connector credentials or approval bypasses.
 */
import type { Context, Hono } from "hono";
import { db } from "./db.js";
import { bots, type UserRecord } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { createWorkflowDraftStore, WorkflowStorageError } from "./workflow-draft-store.js";
import { planWorkflowDraft } from "./workflow-preview.js";
import { eligibleDraftAgents, validateWorkflowDraft, type WorkflowDraft } from "./workflow-draft.js";

type E = { Variables: { user: UserRecord } };
const store = createWorkflowDraftStore(db);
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
function eligibleAgent(ownerId:string,id:string) {
  const b=bots.owned(ownerId,id);
  return !!b && b.kind==="agent" && !b.hidden && !b.parentId && !b.listHidden && !isPrivateBot(id);
}
function checkReferences(ownerId:string,draft:unknown) {
  if(validateWorkflowDraft(draft).ok && !eligibleDraftAgents(draft as WorkflowDraft,id=>eligibleAgent(ownerId,id)))
    throw new WorkflowStorageError(400,"Workflow contains an unavailable agent. Remove or replace its assignment.");
}
export function registerWorkflowDraftRoutes(api: Hono<E>) {
  api.get("/workflow-draft-agents", c=>{
    const ownerId=c.get("user").id;
    return c.json({ids:bots.list(ownerId).filter(b=>eligibleAgent(ownerId,b.id)).map(b=>b.id)});
  });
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
      const draft={...raw,ownerId}; checkReferences(ownerId,draft);
      return c.json({ item: store.create(ownerId, draft) }, 201);
    } catch (e) { return error(c, e); }
  });
  api.put("/workflow-drafts/:id", async c => {
    try {
      const payload = await requestJson(c);
      const ownerId = c.get("user").id;
      const raw = payload.draft;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new WorkflowStorageError(400, "Draft object required.");
      const expectedRevision = payload.expectedRevision;
      if (typeof expectedRevision !== "number") throw new WorkflowStorageError(400, "Expected revision required.");
      const draft={...raw,ownerId}; checkReferences(ownerId,draft);
      return c.json({ item: store.update(ownerId, c.req.param("id"), expectedRevision, draft) });
    } catch (e) { return error(c, e); }
  });
  api.delete("/workflow-drafts/:id", c => {
    try {
      const expected = Number(c.req.query("revision"));
      if (!Number.isSafeInteger(expected) || expected < 1) throw new WorkflowStorageError(400, "Expected revision required.");
      store.remove(c.get("user").id, c.req.param("id"), expected);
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
      checkReferences(c.get("user").id,item.draft);
      const preview = planWorkflowDraft(item.draft as WorkflowDraft, c.get("user").id);
      return c.json({ preview, revision: item.revision });
    } catch (e) { return error(c, e); }
  });
}
