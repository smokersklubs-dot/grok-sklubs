/**
 * Routes of the workflow runner (owner session only, registered after the auth / origin / account-isolation middleware):
 *  - POST /workflow-drafts/:id/run      « Exécuter maintenant » on the saved revision (optional test input);
 *  - GET  /workflow-drafts/:id/runs     the last runs of a workflow, with their step log;
 *  - GET  /workflow-runs/:id            one run;
 *  - GET/POST/DELETE /workflow-credentials  saved keys for the « Appel à un service » block (the secret is accepted on
 *    creation and never returned);
 *  - GET  /workflow-approvals[?status=pending]   external writes held for the owner (unattended runs never write on their own);
 *  - POST /workflow-approvals/:id/decision {decision:"approve"|"refuse"}   approve = that exact request is sent once;
 *  - GET  /workflow-templates           ready-made workflows; POST /workflow-templates/use {template} copies one into a new draft.
 */
import type { Context, Hono } from "hono";
import { db } from "./db.js";
import type { UserRecord } from "./store.js";
import { newId } from "./store.js";
import { createWorkflowDraftStore, WorkflowStorageError } from "./workflow-draft-store.js";
import { workflowCredentials, WorkflowCredentialError } from "./workflow-credentials.js";
import { evaluateWorkflowData } from "./workflow-data.js";
import { checkRunnableFor, LOCAL_OPS, runWorkflow, workflowRuns } from "./workflow-runner.js";
import { WORKFLOW_TEMPLATES } from "./workflow-templates.js";
import { writeApprovals, WriteApprovalError, type WriteStatus } from "./workflow-write-approvals.js";
import { listWorkflowFileAgents,listWorkflowFiles,pinFileImport,WorkflowFileError } from "./workflow-file-import.js";
import { refusalText } from "./apierrors.js";

type E = { Variables: { user: UserRecord } };
const store = createWorkflowDraftStore(db);
/** One manual run at a time per account: a second click waits for the first instead of doubling the calls. */
const running = new Set<string>();

async function json(c: Context<E>, max = 100_000): Promise<Record<string, unknown>> {
  const size = Number(c.req.header("content-length") || 0);
  if (!Number.isFinite(size) || size > max) throw new WorkflowStorageError(413, "Requête trop grande.");
  const text = await c.req.text();
  if (Buffer.byteLength(text) > max) throw new WorkflowStorageError(413, "Requête trop grande.");
  if (!text.trim()) return {};
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new WorkflowStorageError(400, "JSON invalide."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new WorkflowStorageError(400, "Objet JSON attendu.");
  return data as Record<string, unknown>;
}
function failure(c: Context<E>, e: unknown) {
  if (e instanceof WriteApprovalError) return c.json({ error: refusalText(c, e.message) }, e.status as 404 | 409);
  if (e instanceof WorkflowStorageError || e instanceof WorkflowCredentialError) return c.json({ error: refusalText(c, e.message) }, e.status);
  throw e;
}

const WRITE_STATUS = new Set(["pending", "sending", "done", "failed", "uncertain", "refused", "expired"]);
export function registerWorkflowRunRoutes(api: Hono<E>) {
  // Only metadata for this owner; the selected file is verified and pinned, never exposed by a URL.
  api.get("/workflow-files",(c)=>{try {const ownerId=c.get("user").id;const botId=c.req.query("botId");return botId===undefined?c.json({agents:listWorkflowFileAgents(ownerId)}):c.json({files:listWorkflowFiles(ownerId,botId)});}catch(e){if(e instanceof WorkflowFileError)return c.json({error:refusalText(c,e.message)},e.status);throw e;}});
  api.post("/workflow-files/reference",async c=>{try{return c.json({operation:pinFileImport(c.get("user").id,await json(c,2000))});}catch(e){if(e instanceof WorkflowFileError)return c.json({error:refusalText(c,e.message)},e.status);return failure(c,e);}});
  api.get("/workflow-approvals", (c) => {
    const status = c.req.query("status");
    if (status !== undefined && !WRITE_STATUS.has(status)) return c.json({ error: refusalText(c, "Unknown status.") }, 400);
    return c.json({ approvals: writeApprovals.list(c.get("user").id, status as WriteStatus | undefined) });
  });
  api.post("/workflow-approvals/:id/decision", async (c) => {
    try {
      const body = await json(c, 2_000);
      if (body.decision !== "approve" && body.decision !== "refuse") throw new WorkflowStorageError(400, "Réponds « approve » ou « refuse ».");
      return c.json({ approval: await writeApprovals.decide(c.get("user").id, c.req.param("id"), body.decision) });
    } catch (e) { return failure(c, e); }
  });
  api.post("/workflow-drafts/:id/run", async (c) => {
    const ownerId = c.get("user").id;
    try {
      const body = await json(c);
      const item = store.get(ownerId, c.req.param("id"));
      if (!item) throw new WorkflowStorageError(404, "Workflow introuvable.");
      if (body.expectedRevision !== undefined && body.expectedRevision !== item.revision)
        throw new WorkflowStorageError(409, "Le workflow a changé depuis ton dernier enregistrement : recharge-le avant de l'exécuter.");
      try { checkRunnableFor(item.draft, ownerId); } catch (e) { return c.json({ error: (e as Error).message }, 400); }
      if (running.has(ownerId)) return c.json({ error: refusalText(c, "A run is already in progress: wait for it to finish.") }, 409);
      let until: string | undefined;
      if (body.until !== undefined) {
        if (typeof body.until !== "string" || !item.draft.nodes.some((n) => n.id === body.until)) return c.json({ error: refusalText(c, "Block not found in this workflow.") }, 400);
        until = body.until;
      }
      running.add(ownerId);
      try {
        const run = await runWorkflow(item.draft, ownerId, { source: "manual", revision: item.revision, ...(until ? { until } : {}), ...(body.input !== undefined ? { input: body.input } : {}) });
        return c.json({ run });
      } finally { running.delete(ownerId); }
    } catch (e) { return failure(c, e); }
  });
  /** Live preview of a local data block on a sample (the previous step's last output). Pure computation: no run is stored, nothing is sent, no connector or model is touched. */
  api.post("/workflow-ops/preview", async (c) => {
    try {
      const body = await json(c, 200_000);
      const op = body.operation;
      if (!op || typeof op !== "object" || Array.isArray(op) || !LOCAL_OPS.includes(String((op as Record<string, unknown>).kind)))
        return c.json({ ok: false, error: "Opération inconnue." });
      try {
        const value = evaluateWorkflowData(body.sample === undefined ? null : body.sample, op);
        const text = JSON.stringify(value);
        if (Buffer.byteLength(text) > 100_000) return c.json({ ok: false, error: "Résultat trop long pour l'aperçu (il sera complet à l'exécution)." });
        return c.json({ ok: true, value });
      } catch (e) {
        if ((op as Record<string,unknown>).kind === "join" && e instanceof Error && e.message.startsWith("Jointure :")) return c.json({ok:false,error:e.message});
        return c.json({ ok: false, error: "Cette opération ne s'applique pas à cet échantillon : champ absent, liste attendue ou paramètre incomplet." });
      }
    } catch (e) { return failure(c, e); }
  });
  /** Test the saved graph with samples, never external calls or production history. Revision is mandatory. */
  api.post("/workflow-drafts/:id/test", async (c) => {
    const ownerId = c.get("user").id;
    try {
      const body = await json(c);
      const item = store.get(ownerId,c.req.param("id"));
      if (!item) throw new WorkflowStorageError(404,"Workflow introuvable.");
      if (body.expectedRevision !== item.revision) throw new WorkflowStorageError(409,"Le workflow a changé : recharge-le avant de le tester.");
      if (running.has(ownerId)) return c.json({ error:refusalText(c, "A run is already in progress: wait for it to finish.") },409);
      const until = body.until;
      if (until !== undefined && (typeof until !== "string" || !item.draft.nodes.some(n => n.id === until))) return c.json({error:refusalText(c, "Block not found in this workflow.")},400);
      running.add(ownerId);
      try {
        const run = await runWorkflow(item.draft,ownerId,{source:"test",revision:item.revision,...(typeof until === "string" ? {until} : {}),...(body.input !== undefined ? {input:body.input} : {})});
        return c.json({run});
      } catch (e) { return c.json({error:(e as Error).message},400); }
      finally { running.delete(ownerId); }
    } catch (e) { return failure(c,e); }
  });
  api.get("/workflow-drafts/:id/runs", (c) => {
    const ownerId = c.get("user").id;
    if (!store.get(ownerId, c.req.param("id"))) return c.json({ error: refusalText(c, "Workflow not found.") }, 404);
    return c.json({ runs: workflowRuns.list(ownerId, c.req.param("id"), Number(c.req.query("limit") ?? 20) || 20) });
  });
  api.get("/workflow-runs/:id", (c) => {
    const run = workflowRuns.get(c.get("user").id, c.req.param("id"));
    return run ? c.json({ run }) : c.json({ error: refusalText(c, "Run not found.") }, 404);
  });

  api.get("/workflow-credentials", (c) => c.json({ credentials: workflowCredentials.list(c.get("user").id) }));
  api.post("/workflow-credentials", async (c) => {
    try { return c.json({ credential: workflowCredentials.create(c.get("user").id, await json(c, 10_000)) }, 201); }
    catch (e) { return failure(c, e); }
  });
  api.delete("/workflow-credentials/:id", (c) => {
    try { workflowCredentials.remove(c.get("user").id, c.req.param("id")); return c.json({ ok: true }); }
    catch (e) { return failure(c, e); }
  });

  api.get("/workflow-templates", (c) => c.json({ templates: WORKFLOW_TEMPLATES }));
  api.post("/workflow-templates/use", async (c) => {
    const ownerId = c.get("user").id;
    try {
      const body = await json(c, 2_000);
      const t = WORKFLOW_TEMPLATES.find((x) => x.id === body.template);
      if (!t) return c.json({ error: refusalText(c, "Model not found.") }, 404);
      const item = store.create(ownerId, { id: newId("wf").replace(/[^a-zA-Z0-9_-]/g, ""), ownerId, version: 1, status: "draft", nodes: structuredClone(t.nodes), edges: structuredClone(t.edges) });
      return c.json({ item, template: { id: t.id, name: t.name } }, 201);
    } catch (e) { return failure(c, e); }
  });
}
