/**
 * WF02 — HTTP routes of the Workflow Studio beyond draft CRUD (workflow-draft-routes.ts): runs, approvals, activation,
 * the studio overview, templates and the AI composer. Registered after the session middleware: the owner is always the
 * signed-in account, never a value of the request. The webhook entry (`registerWorkflowHookPublic`) is the only public
 * route: an unguessable token, a size cap, and nothing but « start a run » (which still waits for approvals).
 */
import { randomUUID } from "node:crypto";
import type { Context, Env, Hono } from "hono";
import type { UserRecord } from "./store.js";
import { bots } from "./store.js";
import { connectors } from "./connectors.js";
import { instantiateTemplate, templateById } from "./clientshared/workflowtemplates.js";
import { composeWorkflow } from "./workflow-composer.js";
import { WorkflowRunError } from "./workflow-engine.js";
import { WorkflowStorageError } from "./workflow-draft-store.js";
import { liveDeps } from "./workflow-live.js";
import { workflowDrafts, workflowEngine, workflowService } from "./workflow-runtime.js";
import type { WorkflowDraft } from "./workflow-graph.js";

type E = { Variables: { user: UserRecord } };
const MAX_BODY = 100_000;

function fail(c: Context<E>, e: unknown) {
  if (e instanceof WorkflowRunError || e instanceof WorkflowStorageError) return c.json({ error: e.message }, e.status);
  throw e;
}
async function body(c: Context): Promise<Record<string, unknown>> {
  const size = Number(c.req.header("content-length") || 0);
  if (!Number.isFinite(size) || size > MAX_BODY) throw new WorkflowRunError(400, "Request too large.");
  const data: unknown = await c.req.json().catch(() => ({}));
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
}
const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const newDraftId = () => "wf_" + randomUUID().replace(/-/g, "").slice(0, 24);
const ownCompanion = (userId: string, botId: unknown): string | undefined => {
  if (typeof botId !== "string" || !botId) return undefined;
  const b = bots.owned(userId, botId);
  return b && b.kind === "agent" ? b.id : undefined;
};

/** The composer's model call: the chosen companion's own model (no tools); null when it has none. */
export const composerAsk = (userId: string, botId: string | undefined) => botId
  ? async (system: string, prompt: string) => (await liveDeps.askAgent(userId, { botId, system, prompt, maxTokens: 3000, signal: AbortSignal.timeout(90_000) })).text
  : null;

/** Starts a test run of the saved draft (« Exécuter »). Shared by the route and the agent tool. */
export function runDraftNow(userId: string, workflowId: string, payload: unknown) {
  const item = workflowDrafts.get(userId, workflowId);
  if (!item) throw new WorkflowRunError(404, "Workflow not found.");
  return workflowEngine.startRun(userId, { draft: item.draft as WorkflowDraft, revision: item.revision, triggerType: "trigger.manual", payload: payload ?? {} }).run;
}

export function registerWorkflowRunRoutes(api: Hono<E>) {
  api.get("/workflow-studio/overview", (c) => {
    const id = c.get("user").id;
    const activations = workflowService.activations(id);
    return c.json({ stats: { active: activations.length, ...workflowEngine.stats(id, startOfDay()) }, activations, approvals: workflowEngine.pendingApprovals(id) });
  });
  // The account's connected apps and their actions, for the « Application » node (existing authorization only).
  api.get("/workflow-studio/apps", async (c) => {
    const timeout = new Promise<never[]>((r) => setTimeout(() => r([]), 8000).unref?.());
    const tools = await Promise.race([connectors.toolsFor(c.get("user").id), timeout]).catch(() => []);
    return c.json({ tools: tools.slice(0, 300).map((t) => ({ connectorId: t.connectorId, connectorName: t.connectorName, tool: t.remoteName, readOnly: t.readOnly })) });
  });
  api.post("/workflow-drafts/:id/run", async (c) => {
    try { const b = await body(c); return c.json({ run: runDraftNow(c.get("user").id, c.req.param("id"), b.payload) }, 201); }
    catch (e) { return fail(c, e); }
  });
  api.post("/workflow-drafts/:id/activate", (c) => {
    try { return c.json({ activation: workflowService.activate(c.get("user").id, c.req.param("id")) }); } catch (e) { return fail(c, e); }
  });
  // Someone else's workflow (or none) is not found: 404 before anything else.
  const notMine = (c: Context<E>) => !workflowDrafts.get(c.get("user").id, c.req.param("id") ?? "");
  api.delete("/workflow-drafts/:id/activate", (c) => notMine(c) ? c.json({ error: "Workflow not found." }, 404) : c.json({ deactivated: workflowService.deactivate(c.get("user").id, c.req.param("id")) }));
  api.get("/workflow-drafts/:id/activation", (c) => notMine(c) ? c.json({ error: "Workflow not found." }, 404) : c.json({ activation: workflowService.activationOf(c.get("user").id, c.req.param("id")) }));

  api.get("/workflow-runs", (c) => c.json({ runs: workflowEngine.listRuns(c.get("user").id, c.req.query("workflowId") || undefined, Math.min(100, Number(c.req.query("limit")) || 30)) }));
  api.get("/workflow-runs/:id", (c) => {
    const run = workflowEngine.getRun(c.get("user").id, c.req.param("id"));
    return run ? c.json({ run }) : c.json({ error: "Run not found." }, 404);
  });
  for (const action of ["cancel", "pause", "resume"] as const) {
    api.post(`/workflow-runs/:id/${action}`, (c) => {
      try { return c.json({ run: workflowEngine[action](c.get("user").id, c.req.param("id")) }); } catch (e) { return fail(c, e); }
    });
  }
  api.get("/workflow-approvals", (c) => c.json({ approvals: workflowEngine.pendingApprovals(c.get("user").id) }));
  api.post("/workflow-approvals/:id", async (c) => {
    try {
      if (!workflowEngine.approvalOf(c.get("user").id, c.req.param("id"))) throw new WorkflowRunError(404, "Approval not found.");
      const b = await body(c);
      if (typeof b.approve !== "boolean" || typeof b.payloadHash !== "string") throw new WorkflowRunError(400, "approve and payloadHash are required.");
      return c.json({ approval: workflowEngine.decide(c.get("user").id, c.req.param("id"), b.approve, b.payloadHash) });
    } catch (e) { return fail(c, e); }
  });

  api.post("/workflow-drafts/from-template", async (c) => {
    try {
      const b = await body(c);
      const userId = c.get("user").id;
      const t = typeof b.templateId === "string" ? templateById(b.templateId) : undefined;
      if (!t) throw new WorkflowRunError(404, "Unknown template.");
      const draft = instantiateTemplate(t, { id: newDraftId(), ownerId: userId, botId: ownCompanion(userId, b.botId), name: typeof b.name === "string" ? b.name : undefined });
      return c.json({ item: workflowDrafts.create(userId, draft) }, 201);
    } catch (e) { return fail(c, e); }
  });
  api.post("/workflow-compose", async (c) => {
    try {
      const b = await body(c);
      const userId = c.get("user").id;
      const request = typeof b.request === "string" ? b.request.trim() : "";
      if (!request || request.length > 2000) throw new WorkflowRunError(400, "Describe the workflow in 1–2000 characters.");
      const botId = ownCompanion(userId, b.botId);
      const composed = await composeWorkflow(request, { id: newDraftId(), ownerId: userId, botId, ask: composerAsk(userId, botId) });
      return c.json({ item: workflowDrafts.create(userId, composed.draft), source: composed.source, templateId: composed.templateId ?? null, note: composed.note }, 201);
    } catch (e) { return fail(c, e); }
  });
}

/** Public webhook entry: POST /api/workflow-hooks/<token>. Registered before the session middleware. */
export function registerWorkflowHookPublic<T extends Env>(api: Hono<T>) {
  api.post("/workflow-hooks/:token", async (c) => {
    const size = Number(c.req.header("content-length") || 0);
    if (!Number.isFinite(size) || size > 64_000) return c.json({ error: "Too large." }, 413);
    const text = await c.req.text().catch(() => "");
    if (text.length > 64_000) return c.json({ error: "Too large." }, 413);
    let payload: unknown = text;
    try { payload = text ? JSON.parse(text) : {}; } catch { /* plain text payload */ }
    try {
      const r = workflowService.onWebhook(c.req.param("token"), payload, c.req.header("idempotency-key") ?? undefined);
      return r ? c.json({ accepted: true, runId: r.runId, duplicate: !r.created }, 202) : c.json({ error: "Not found." }, 404);
    } catch (e) {
      if (e instanceof WorkflowRunError) return c.json({ error: e.message }, e.status);
      throw e;
    }
  });
}
