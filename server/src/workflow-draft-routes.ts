/**
 * WF01 — authenticated draft CRUD and side-effect-free simulation endpoints.
 * Registered *after* the main routes.ts auth / origin / account-isolation middleware.
 * Never exposes public execution, connector credentials or approval bypasses.
 */
import { writeApprovals } from "./workflow-write-approvals.js";
import type { Context, Hono } from "hono";
import { db, q } from "./db.js";
import { chantiers, tasks } from "./chantiers.js";
import { projectWorkflowRuntime, type WorkflowRuntimeStatus, type TransferRow } from "./workflow-runtime-status.js";
import { structuredMixedProposal, MIXED_LOCAL_OPS } from "./workflow-mixed-contract.js";
import { workflowHasStableMappings } from "./workflow-reference.js";
import { workflowChantierProposal } from "./workflow-chantier-proposal.js";
import { bots, type UserRecord } from "./store.js";
import { universalCapabilities, universalCapabilitySources } from "./universal-capability-source.js";
import { workflowResults } from "./workflow-result-runtime.js";
import { describeOperation, preflightOperation } from "./universal-operation-contract.js";
import { evaluateWorkflowData } from "./workflow-data.js";
import { inspectOpenApi } from "./workflow-openapi.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { createWorkflowDraftStore, WorkflowStorageError } from "./workflow-draft-store.js";
import { planWorkflowDraft } from "./workflow-preview.js";
import { eligibleDraftAgents, validateWorkflowDraft, type WorkflowDraft } from "./workflow-draft.js";
import { refusalText } from "./apierrors.js";
import { registerWorkflowCompanionRoutes } from "./workflow-companion-routes.js";
import { nativeWorkflowCompanionPlan } from "./workflow-companion-native.js";

type E = { Variables: { user: UserRecord } };
const store = createWorkflowDraftStore(db);
// Keep the link even if a native project is removed; do not silently recreate work.
q.run(`CREATE TABLE IF NOT EXISTS workflow_chantier_links (
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 draft_id TEXT NOT NULL, revision INTEGER NOT NULL, fingerprint TEXT NOT NULL,
 chantier_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(owner_id,draft_id,revision))`);
q.run(`CREATE TABLE IF NOT EXISTS workflow_mixed_contracts (
 chantier_id TEXT PRIMARY KEY REFERENCES chantiers(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 draft_id TEXT NOT NULL, revision INTEGER NOT NULL, fingerprint TEXT NOT NULL, draft_json TEXT NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS workflow_transfer_receipts (
 chantier_id TEXT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
 task_key TEXT NOT NULL, attempt INTEGER NOT NULL, batch_id TEXT NOT NULL, upstream_key TEXT NOT NULL,
 files INTEGER NOT NULL, bytes INTEGER NOT NULL, manifest_hash TEXT NOT NULL, verified_at INTEGER NOT NULL,
 PRIMARY KEY(chantier_id,task_key,attempt,batch_id,upstream_key))`);
function error(c: Context<E>, e: unknown) {
  if (e instanceof WorkflowStorageError) return c.json({ error: refusalText(c, e.message) }, e.status);
  if (e instanceof Error && (e.message.includes("Workflow") || e.message.includes("trigger") || e.message.includes("node")))
    return c.json({ error: refusalText(c, e.message) }, 400);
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
/** Hard body limit for these local, deterministic utilities, including chunked requests. */
async function boundedRequest(c:Context<E>):Promise<Record<string,unknown>>{
 const reader=c.req.raw.body?.getReader();
 if(!reader)throw new WorkflowStorageError(400,"JSON body required.");
 const chunks:Uint8Array[]=[];let total=0;
 try{
  for(;;){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>300000){await reader.cancel();throw new WorkflowStorageError(413,"Request too large.");}chunks.push(part.value);}
 }finally{reader.releaseLock();}
 let value:unknown;try{value=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw new WorkflowStorageError(400,"JSON body required.");}
 if(!value||typeof value!=="object"||Array.isArray(value))throw new WorkflowStorageError(400,"JSON object required.");
 return value as Record<string,unknown>;
}
export function registerWorkflowDraftRoutes(api: Hono<E>) {
  registerWorkflowCompanionRoutes(api,{get:store.get,bot:(owner,id)=>eligibleAgent(owner,id)?bots.owned(owner,id):null},nativeWorkflowCompanionPlan);
  api.post("/workflow-data/evaluate",async c=>{
    c.header("Cache-Control","private, no-store");
    try{const body=await boundedRequest(c);return c.json({result:evaluateWorkflowData(body.input,body.operation),externalExecution:false});}
    catch(e){if(e instanceof WorkflowStorageError)return error(c,e);return c.json({ error: refusalText(c, "Invalid or unsupported workflow data operation.")},400);}
  });
  api.post("/workflow-capabilities/openapi-inspect",async c=>{
    c.header("Cache-Control","private, no-store");
    try{const body=await boundedRequest(c);return c.json(inspectOpenApi(body.document));}
    catch(e){if(e instanceof WorkflowStorageError)return error(c,e);return c.json({ error: refusalText(c, "Invalid or unsupported OpenAPI JSON document.")},400);}
  });
  api.get("/universal-capabilities/:id/contract",c=>{
    const ownerId=c.get("user").id,botId=c.req.query("botId")??"";
    if(!eligibleAgent(ownerId,botId))return c.json({ error: refusalText(c, "Agent not available.")},404);
    c.header("Cache-Control","private, no-store");
    try{return c.json(describeOperation(universalCapabilitySources(ownerId,botId),c.req.param("id")));}
    catch{return c.json({ error: refusalText(c, "Operation contract unavailable or unsupported.")},400);}
  });
  api.post("/universal-capabilities/:id/preflight",async c=>{
    c.header("Cache-Control","private, no-store");
    try{
      const body=await boundedRequest(c),ownerId=c.get("user").id;
      if(typeof body.botId!=="string"||!eligibleAgent(ownerId,body.botId))return c.json({ error: refusalText(c, "Agent not available.")},404);
      if(typeof body.schemaHash!=="string")return c.json({ error: refusalText(c, "Expected schema hash required.")},400);
      return c.json(preflightOperation(universalCapabilitySources(ownerId,body.botId),c.req.param("id"),body.schemaHash,body.args));
    }catch(e){if(e instanceof WorkflowStorageError)return error(c,e);return c.json({ error: refusalText(c, "Operation contract or arguments unavailable or invalid.")},400);}
  });
  api.get("/workflow-capabilities",c=>{
    const ownerId=c.get("user").id,botId=c.req.query("botId")??"";
    if(!eligibleAgent(ownerId,botId))return c.json({ error: refusalText(c, "Agent not available.")},404);
    c.header("Cache-Control","private, no-store");
    return c.json(universalCapabilities(ownerId,botId));
  });
  api.get("/workflow-draft-agents", c=>{
    const ownerId=c.get("user").id;
    return c.json({ids:bots.list(ownerId).filter(b=>eligibleAgent(ownerId,b.id)).map(b=>b.id)});
  });
  api.get("/workflow-drafts", c => c.json({ drafts: store.list(c.get("user").id) }));
  api.get("/workflow-drafts/:id", c => {
    const found = store.get(c.get("user").id, c.req.param("id"));
    return found ? c.json({ item: found }) : c.json({ error: refusalText(c, "Workflow not found.") }, 404);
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
      const ownerId = c.get("user").id;
      if(!store.get(ownerId,c.req.param("id")))throw new WorkflowStorageError(404,"Workflow not found.");
      const payload = await requestJson(c);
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
      if(!store.get(c.get("user").id,c.req.param("id")))throw new WorkflowStorageError(404,"Workflow not found.");
      const expected = Number(c.req.query("revision"));
      if (!Number.isSafeInteger(expected) || expected < 1) throw new WorkflowStorageError(400, "Expected revision required.");
      store.remove(c.get("user").id, c.req.param("id"), expected);
      // Deleting a workflow stops everything it waits for: its held writes are cancelled and its waiting runs closed.
      writeApprovals.cancelForDraft(c.get("user").id, c.req.param("id"));
      return c.json({ removed: true });
    } catch (e) { return error(c, e); }
  });
  api.get("/workflow-drafts/:id/history", c => {
    const ownerId = c.get("user").id;
    const id = c.req.param("id");
    if (!store.get(ownerId, id)) return c.json({ error: refusalText(c, "Workflow not found.") }, 404);
    return c.json({ history: store.history(ownerId, id) });
  });
  // Owner-only result history; a changed or inaccessible graph cannot expose the old result.
  function resultProject(c:Context<E>){
    const owner=c.get("user").id,id=c.req.param("id"),revision=Number(c.req.query("revision"));
    if(!id||!Number.isSafeInteger(revision)||revision<1)return null;
    const item=store.get(owner,id);
    if(!item||item.revision!==revision)return null;
    const link=q.get<{chantier_id:string;fingerprint:string}>("SELECT chantier_id,fingerprint FROM workflow_chantier_links WHERE owner_id=? AND draft_id=? AND revision=?",owner,id,revision);
    if(!link||link.fingerprint!==planWorkflowDraft(item.draft,owner).fingerprint)return null;
    const project=chantiers.owned(owner,link.chantier_id);
    if(!project||projectWorkflowRuntime(item.draft,owner,revision,project,tasks.of(project.id),agent=>eligibleAgent(owner,agent)).state!=="linked")return null;
    return {owner,project};
  }
  api.get("/workflow-drafts/:id/tool-results",c=>{
    c.header("Cache-Control","private, no-store");
    const scope=resultProject(c);if(!scope)return c.json({ error: refusalText(c, "Workflow results unavailable.")},404);
    return c.json({captureEnabled:workflowResults.policy(scope.owner,scope.project.id),receipts:workflowResults.history(scope.owner,scope.project.id,Date.now())});
  });
  api.put("/workflow-drafts/:id/tool-results/policy",async c=>{
    c.header("Cache-Control","private, no-store");
    try{
      const owner=c.get("user").id,id=c.req.param("id"),revision=Number(c.req.query("revision"));
      const knownLink=q.get<{chantier_id:string}>("SELECT chantier_id FROM workflow_chantier_links WHERE owner_id=? AND draft_id=? AND revision=?",owner,id,revision);
      if(!knownLink||!chantiers.owned(owner,knownLink.chantier_id))return c.json({ error: refusalText(c, "Workflow results unavailable.")},404);
      const body=await boundedRequest(c);
      if(typeof body.enabled!=="boolean")return c.json({ error: refusalText(c, "Explicit capture preference required.")},400);
      // Revocation remains possible for an owner even if the workflow revision or plan changed.
      if(!body.enabled){
        const owner=c.get("user").id,id=c.req.param("id"),revision=Number(c.req.query("revision"));
        if(!Number.isSafeInteger(revision)||revision<1)return c.json({ error: refusalText(c, "Expected revision required.")},400);
        const link=q.get<{chantier_id:string}>("SELECT chantier_id FROM workflow_chantier_links WHERE owner_id=? AND draft_id=? AND revision=?",owner,id,revision);
        if(!link||!workflowResults.setPolicy(owner,link.chantier_id,false))return c.json({ error: refusalText(c, "Workflow results unavailable.")},404);
        return c.json({captureEnabled:false});
      }
      const scope=resultProject(c);
      if(!scope)return c.json({ error: refusalText(c, "Workflow results unavailable.")},404);
      if(body.enabled&&scope.project.status!=="proposed")return c.json({ error: refusalText(c, "Enable result capture before native approval.")},409);
      workflowResults.setPolicy(scope.owner,scope.project.id,body.enabled);
      return c.json({captureEnabled:body.enabled});
    }catch(e){if(e instanceof WorkflowStorageError)return error(c,e);return c.json({ error: refusalText(c, "Result policy unavailable.")},400);}
  });
  api.get("/workflow-drafts/:id/tool-results/:receipt",c=>{
    c.header("Cache-Control","private, no-store");
    const scope=resultProject(c);if(!scope)return c.json({ error: refusalText(c, "Workflow result unavailable.")},404);
    const result=workflowResults.read(scope.owner,scope.project.id,c.req.param("receipt"),Date.now());
    return result?c.json({result}):c.json({ error: refusalText(c, "Workflow result unavailable.")},404);
  });
  api.get("/workflow-drafts/:id/runtime",c=>{
    const ownerId=c.get("user").id,id=c.req.param("id"),revision=Number(c.req.query("revision"));
    const item=store.get(ownerId,id);
    if(!item)return c.json({ error: refusalText(c, "Workflow not found.")},404);
    if(!Number.isSafeInteger(revision)||revision<1)return c.json({ error: refusalText(c, "Expected revision required.")},400);
    if(item.revision!==revision)return c.json({ error: refusalText(c, "Workflow changed; reload before monitoring.")},409);
    const link=q.get<{chantier_id:string;fingerprint:string}>("SELECT chantier_id,fingerprint FROM workflow_chantier_links WHERE owner_id=? AND draft_id=? AND revision=?",ownerId,id,revision);
    c.header("Cache-Control","private, no-store");
    const base={workflowId:id,revision,observedAt:Date.now(),chantierId:null,chantierStatus:null,nodes:[],transfers:[]};
    if(!link)return c.json({ ...base,state:"unlinked"} satisfies WorkflowRuntimeStatus);
    if(link.fingerprint!==planWorkflowDraft(item.draft,ownerId).fingerprint)return c.json({...base,state:"unavailable"} satisfies WorkflowRuntimeStatus);
    const project=chantiers.owned(ownerId,link.chantier_id);
    const receipts=project?q.all<TransferRow>("SELECT task_key,upstream_key,attempt,batch_id,files,bytes,verified_at FROM workflow_transfer_receipts WHERE chantier_id=? ORDER BY verified_at DESC,batch_id DESC LIMIT 300",project.id):[];
    return c.json(projectWorkflowRuntime(item.draft,ownerId,revision,project,project?tasks.of(project.id):[],agent=>eligibleAgent(ownerId,agent),Date.now(),receipts));
  });
  api.post("/workflow-drafts/:id/chantier-proposal", async c=>{
    try {
      const ownerId=c.get("user").id, id=c.req.param("id");
      if(!store.get(ownerId,id))throw new WorkflowStorageError(404,"Workflow not found.");
      const body=await requestJson(c);
      if(!Number.isSafeInteger(body.expectedRevision))throw new WorkflowStorageError(400,"Expected revision required.");
      const out=q.tx(()=>{
        const item=store.get(ownerId,id);
        if(!item)throw new WorkflowStorageError(404,"Workflow not found.");
        if(item.revision!==body.expectedRevision)throw new WorkflowStorageError(409,"Workflow changed; reload before preparing.");
        if(workflowHasStableMappings(item.draft.nodes))throw new WorkflowStorageError(400,"Les références de blocs sont actuellement exécutables uniquement dans un workflow direct ; aucun chantier n’a été créé.");
        const mixed=item.draft.nodes.some(n=>n.kind==="agent")&&item.draft.nodes.some(n=>n.kind==="action"&&MIXED_LOCAL_OPS.some(k=>k===(n.config?.operation as {kind?:unknown}|undefined)?.kind));
        const p=mixed ? structuredMixedProposal(item.draft,ownerId,agent=>eligibleAgent(ownerId,agent)) : workflowChantierProposal(item.draft,ownerId,agent=>eligibleAgent(ownerId,agent));
        const fingerprint=planWorkflowDraft(item.draft,ownerId).fingerprint;
        const old=q.get<{chantier_id:string;fingerprint:string}>("SELECT chantier_id,fingerprint FROM workflow_chantier_links WHERE owner_id=? AND draft_id=? AND revision=?",ownerId,id,item.revision);
        if(old){
          const c=chantiers.owned(ownerId,old.chantier_id);
          if(!c||old.fingerprint!==fingerprint)throw new WorkflowStorageError(409,"Previous workflow proposal is unavailable; no duplicate was created.");
          return {chantierId:c.id,status:c.status,created:false,executionAuthorized:false};
        }
        const count=q.get<{n:number}>("SELECT COUNT(*) AS n FROM workflow_chantier_links WHERE owner_id=?",ownerId)?.n??0;
        if(count>=200)throw new WorkflowStorageError(409,"Workflow proposal limit reached.");
        const project=chantiers.create(ownerId,{title:"Workflow "+id,brief:"Review the imported manual agent graph and complete its task contracts before approval. No execution was requested by this import.",plannerBotId:p.plannerBotId});
        chantiers.set(project.id,{status:"proposed",plan:p.plan});
        q.run("INSERT INTO workflow_chantier_links(owner_id,draft_id,revision,fingerprint,chantier_id) VALUES(?,?,?,?,?)",ownerId,id,item.revision,fingerprint,project.id);
        if(mixed)q.run("INSERT INTO workflow_mixed_contracts(chantier_id,owner_id,draft_id,revision,fingerprint,draft_json) VALUES(?,?,?,?,?,?)",project.id,ownerId,id,item.revision,fingerprint,JSON.stringify(item.draft));
        return {chantierId:project.id,status:"proposed",created:true,executionAuthorized:false};
      });
      return c.json(out,out.created?201:200);
    }catch(e){return error(c,e);}
  });
  api.post("/workflow-drafts/:id/preview", c => {
    try {
      const item = store.get(c.get("user").id, c.req.param("id"));
      if (!item) return c.json({ error: refusalText(c, "Workflow not found.") }, 404);
      checkReferences(c.get("user").id,item.draft);
      const preview = planWorkflowDraft(item.draft as WorkflowDraft, c.get("user").id);
      return c.json({ preview, revision: item.revision });
    } catch (e) { return error(c, e); }
  });
}
