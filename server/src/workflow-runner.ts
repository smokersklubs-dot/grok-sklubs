/**
 * The workflow runner: executes a saved workflow graph for real and keeps a step-by-step run log.
 *
 * It extends the deterministic JSON evaluation of workflow-routine-data.ts (same node semantics: trigger input,
 * conditions with VRAI/FAUX branches, select / filter / map / merge operations, report) with the « Appel à un service »
 * HTTP block (workflow-http.ts), and is started by:
 *  - the owner's « Exécuter maintenant » (manual, from the studio);
 *  - a native routine in « workflow » mode (automations.ts → workflow-routine-runtime.ts): schedule, web address
 *    (webhook, the call's data become the trigger's input) or internal event (its data become the input).
 * Agent blocks are not run here: they go through a chantier (workflow-chantier-proposal.ts), so the runner refuses a graph
 * that contains one, before doing anything. A « Validation humaine » block (kind « approval ») is a pause: the run stops as
 * « awaiting_approval » with a card in « Écritures à approuver »; validating continues the graph with the data that reached
 * the block, refusing or letting it expire (24 h) stops the run (workflow-write-approvals.ts holdGate).
 *
 * Limits: 50 blocks, 20 HTTP blocks, 5 minutes per run, 512 KB of data in flight; the run stops at the first failing
 * block (a block marked « continuer en cas d'échec » passes its error answer on instead).
 * The log keeps, per block: status, duration, tries, and a short preview of what it produced, with the saved keys and
 * anything that looks like a secret masked. Owner-scoped; the last 50 runs plus active/linked receipt evidence are kept.
 */
import { createHash } from "node:crypto";
import { db, q } from "./db.js";
import { createWorkflowDraftStore } from "./workflow-draft-store.js";
import { maskSecrets } from "./shared.js";
import { newId, now } from "./store.js";
import { assertWorkflowOwner, isChantierOnlyKind, validateWorkflowDraft, type WorkflowDraft, type WorkflowNode } from "./workflow-draft.js";
import { boundedJson, describeFields, evaluateWorkflowData, firstMatchingCase, parseJoinOperation, type FieldInfo, type Json } from "./workflow-data.js";
import { fillJson, isWriteRequest, resolveRequest, sendRequest, sendPaginatedRead, parseHttpOperation, type HttpAttempt } from "./workflow-http.js";
import { invalidStableWorkflowMappings, workflowActiveSources } from "./workflow-reference.js";
import { GATE_METHOD, WRITE_APPROVAL, closeRun, writeApprovals } from "./workflow-write-approvals.js";
import { WORKFLOW_RUN_PRUNE_SQL } from "./workflow-run-retention.js";
import { MAX_READS, parseConnectorReadOp, preflightConnectorRead, runConnectorRead } from "./workflow-connector-block.js";
import { FILE_IMPORT_LIMITS,parseFileImportOp,readFileImport } from "./workflow-file-import.js";
import { parseConnectorWriteOp,preflightConnectorWrite,prepareConnectorWrite } from "./workflow-connector-write.js";
import { parseArtifactRecordOperation, preflightArtifactRecord, localRecordGate, runArtifactRecord } from "./workflow-artifact-record.js";

q.run(`CREATE TABLE IF NOT EXISTS workflow_runs (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 draft_id TEXT NOT NULL, revision INTEGER NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL,
 started_at INTEGER NOT NULL, ended_at INTEGER, steps TEXT NOT NULL DEFAULT '[]', result TEXT, error TEXT NOT NULL DEFAULT '',
 result_sha256 TEXT, routine_run_id TEXT)`);
q.run("CREATE INDEX IF NOT EXISTS workflow_runs_draft ON workflow_runs(owner_id, draft_id, started_at)");

export const RUN_SOURCES = ["manual", "schedule", "webhook", "event", "test"] as const;
export type RunSource = (typeof RUN_SOURCES)[number];
export const RUN_LIMITS = { calls: 100, each: 20, nodes: 50, http: 20, reads: MAX_READS, ms: 5 * 60_000, bytes: 512_000, keep: 50, pin: 100_000 };
export interface RunStep { nodeId: string; label: string; kind: string; status: "ok" | "error" | "skipped" | "waiting"; startedAt: number; ms: number; fields?: FieldInfo[]; input?: string; simulated?: boolean; partial?: boolean; ignored?: boolean; attempts?: HttpAttempt[]; output?: string; error?: string; uncertain?: boolean; sent?: number; pinned?: boolean; read?: boolean }
export interface WorkflowRun { id: string; draftId: string; revision: number; source: RunSource; status: "running" | "ok" | "error" | "awaiting_approval"; startedAt: number; endedAt: number | null; steps: RunStep[]; result: string | null; error: string; resultSha256: string | null }

const PREVIEW = 4000;
const fail = (m: string): never => { throw new Error(m); };
/** An unattended run reached an external write: it is held for the owner, not sent, and not failed. */
class MissingTestSample extends Error {}
class WriteHeld extends Error { constructor(public approvalIds: string[], public what: string, public gate = false) { super("write held"); } }
const has = (o: object | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);
export const LOCAL_OPS = ["select", "filter", "map", "merge", "condition", "split", "sort", "limit", "unique", "set", "summarize", "format", "transform", "join"];

/** Throws, before any effect, when the graph has a block the runner does not run, or exceeds its limits. */
type Switch = { targets: string[]; fallback: string };
export function checkRunnable(draft: WorkflowDraft): { order: string[]; routes: Map<string, { yes: string; no: string }>; switches: Map<string, Switch> } {
  const v = validateWorkflowDraft(draft);
  if (!v.ok) fail(`Workflow invalide : ${v.errors.join(" ; ")}`);
  const invalidMappings=invalidStableWorkflowMappings(draft);
  if(invalidMappings.length)fail("Référence de bloc invalide, supprimée ou hors du chemin précédent : "+invalidMappings.join(", ")+". Reconfigure les champs avant de lancer.");
  if (draft.nodes.length > RUN_LIMITS.nodes) fail(`Un workflow exécuté directement compte ${RUN_LIMITS.nodes} blocs au plus.`);
  const routes = new Map<string, { yes: string; no: string }>();
  const switches = new Map<string, Switch>();
  let http = 0;
  let reads = 0;
  let files = 0;
  for (const n of draft.nodes) {
    if (isChantierOnlyKind(n.kind)) fail(`Le bloc « ${n.label} » (${n.kind === "agent" ? "agent IA" : "validation humaine"}) passe par un chantier : utilise « Préparer un chantier ».`);
    if (n.kind === "condition") {
      if (has(n.config, "cases")) {
        // Several outputs (Switch): ordered cases, each leading to one of this block's next blocks, plus an optional default.
        const cases = n.config!.cases as unknown;
        const targets = draft.edges.filter((e) => e.source === n.id).map((e) => e.target);
        const list = Array.isArray(cases) ? cases as Record<string, unknown>[] : [];
        const to = list.map((c) => c?.target);
        const dflt = n.config!.default;
        if (!Array.isArray(cases) || list.length < 1 || list.length > 10 || to.some((t) => typeof t !== "string" || !targets.includes(t)) || new Set(to).size !== to.length || (dflt !== undefined && (typeof dflt !== "string" || !targets.includes(dflt) || to.includes(dflt))))
          fail(`Le bloc « ${n.label} » : chaque cas doit mener à une sortie différente (10 cas au plus), et la sortie « sinon » à une autre.`);
        try { firstMatchingCase({}, list.map((c) => c.test)); } catch { fail(`Le bloc « ${n.label} » a un test de cas invalide.`); }
        switches.set(n.id, { targets: to as string[], fallback: typeof dflt === "string" ? dflt : "" });
      } else if (!has(n.config, "test")) fail(`La condition « ${n.label} » n'a pas de test.`);
      if (!has(n.config, "cases") && has(n.config, "branches")) {
        const b = n.config!.branches as Record<string, unknown> | null;
        const targets = draft.edges.filter((e) => e.source === n.id).map((e) => e.target);
        if (!b || typeof b !== "object" || typeof b.yes !== "string" || typeof b.no !== "string" || b.yes === b.no || targets.length !== 2 || !targets.includes(b.yes) || !targets.includes(b.no))
          fail(`La condition « ${n.label} » doit relier une sortie VRAI et une sortie FAUX.`);
        routes.set(n.id, { yes: b!.yes as string, no: b!.no as string });
      }
    }
    if (n.config && has(n.config, "onError") && (n.kind !== "action" || !["stop", "continue"].includes(String(n.config.onError)))) fail(`Le bloc « ${n.label} » : « en cas d'erreur » doit être « arrêter » ou « continuer » (blocs de traitement seulement).`);
    if (n.config && has(n.config, "disabled") && (n.kind !== "action" || n.config.disabled !== true)) fail(`Le bloc « ${n.label} » : « désactivé » ne s'applique qu'aux blocs de traitement.`);
    if (n.config && has(n.config, "note") && (typeof n.config.note !== "string" || n.config.note.length > 500)) fail(`Le bloc « ${n.label} » : la note fait 500 caractères au plus.`);
    if (n.config && has(n.config, "pinned")) {
      // Épingler : une sortie fixe pour tester sans rappeler le service. Blocs de traitement seulement ; jamais utilisée hors d'une exécution manuelle.
      if (n.kind !== "action") fail(`Le bloc « ${n.label} » : seules les étapes de traitement peuvent avoir des données épinglées.`);
      let size = 0; try { size = Buffer.byteLength(JSON.stringify(n.config.pinned) ?? ""); } catch { /* not JSON */ }
      if (!size || size > RUN_LIMITS.pin) fail(`Le bloc « ${n.label} » : les données épinglées doivent être du JSON de ${Math.round(RUN_LIMITS.pin / 1000)} Ko au plus.`);
    }
    if (n.config && has(n.config, "each")) {
      const e = n.config.each as Record<string, unknown> | null;
      const isHttp = n.kind === "action" && (n.config.operation as Record<string, unknown> | undefined)?.kind === "http";
      if (!isHttp || !e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).some((k) => k !== "max") || (e.max !== undefined && (!Number.isInteger(e.max) || (e.max as number) < 1 || (e.max as number) > RUN_LIMITS.each)))
        fail(`Le bloc « ${n.label} » : « pour chaque élément » ne s'applique qu'à un appel à un service, avec ${RUN_LIMITS.each} éléments au plus.`);
    }
    if (n.kind === "action") {
      const op = n.config?.operation as Record<string, unknown> | undefined;
      if (!op || typeof op !== "object" || Array.isArray(op)) fail(`Le bloc « ${n.label} » n'a pas d'opération : choisis un traitement ou un appel à un service.`);
      if (op!.kind === "http") {
        http++;
        try { parseHttpOperation(op); if (op!.pagination !== undefined && n.config?.each) fail("Pagination et lecture par élément ne peuvent pas être combinées."); }
        catch (e) { fail(`Le bloc « ${n.label} » : ${(e as Error).message}`); }
      }
      else if (op!.kind === "file_import") {
        if (++files>FILE_IMPORT_LIMITS.perRun)fail("Au plus 5 imports de fichiers par workflow.");
        if(n.config?.disabled || n.config?.onError==="continue" || has(n.config,"pinned") || draft.edges.filter(e=>e.target===n.id).length!==1)fail("Un import de fichier exige une entrée, sans résultat épinglé, désactivation ou erreur ignorée.");
        parseFileImportOp(op);
      }
      else if (op!.kind === "connector_read") { reads++; try { parseConnectorReadOp(op); } catch (e) { fail(`Le bloc « ${n.label} » : ${(e as Error).message}`); } }
      else if(op!.kind==="connector_write"){
        reads++;if(n.config?.onError==="continue")fail("Ce bloc d'écriture ne peut pas ignorer une erreur.");
        try{parseConnectorWriteOp(op);}catch(e){fail(`Le bloc « ${n.label} » : ${(e as Error).message}`);}
      }
      else if (op!.kind === "artifact_record") {
        try { const record=parseArtifactRecordOperation(op); if(record.mode==="upsert"&&n.config?.onError==="continue")fail("Une écriture locale ne peut pas ignorer son erreur."); }
        catch(e){fail(`Le bloc « ${n.label} » : ${(e as Error).message}`);}
      }
      else if (op!.kind === "subworkflow") { if (typeof op!.draftId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(op!.draftId) || Object.keys(op!).some((k) => k !== "kind" && k !== "draftId")) fail(`Le bloc « ${n.label} » : choisis le workflow à réutiliser.`); }
      else if (op!.kind === "join") { try { parseJoinOperation(op, draft.edges.filter(e=>e.target===n.id).map(e=>e.source)); } catch (e) { fail(`Le bloc « ${n.label} » : ${(e as Error).message}`); } }
      else if (!LOCAL_OPS.includes(String(op!.kind))) fail(`Le bloc « ${n.label} » a une opération inconnue.`);
    }
  }
  // « {{@Étape/…}} » must name exactly one block: an unknown or duplicated name fails before anything runs.
  const labels = new Map<string, number>();
  for (const n of draft.nodes) labels.set(n.label.trim(), (labels.get(n.label.trim()) ?? 0) + 1);
  for (const n of draft.nodes) {
    const cfg = n.config ? JSON.stringify(n.config) : "";
    for (const m of cfg.matchAll(/\{\{\s*@([^{}/]+)/g)) {
      const label = m[1]!.trim();
      const count = labels.get(label) ?? 0;
      if (count === 0) fail(`Le bloc « ${n.label} » référence « ${label} », qui n'existe pas (un nom d'étape ne peut pas contenir « / », « { » ni « } »).`);
      if (count > 1) fail(`Le bloc « ${n.label} » référence « ${label} », mais plusieurs étapes portent ce nom : renomme-en une.`);
    }
  }
  if (reads > RUN_LIMITS.reads) fail(`Au plus ${RUN_LIMITS.reads} lectures de connecteur par workflow.`);
  if (http > RUN_LIMITS.http) fail(`Au plus ${RUN_LIMITS.http} appels à un service par workflow.`);
  return { order: v.order, routes, switches };
}

/** checkRunnable plus the contract check of every pinned connector read (no network call, no effect). */
export function checkRunnableFor(draft: WorkflowDraft, ownerId: string) {
  const plan = checkRunnable(draft);
  for (const n of draft.nodes) {
    const op = n.kind === "action" ? (n.config?.operation as Record<string, unknown> | undefined) : undefined;
    if(op?.kind==="artifact_record") { const record=parseArtifactRecordOperation(op); if(record.mode==="upsert"&&has(n.config,"pinned"))fail("Supprime l’échantillon avant une écriture locale réelle."); preflightArtifactRecord(ownerId,record);continue; }
    if (op?.kind === "subworkflow") { subworkflowOf(draft, ownerId, op, n.label); continue; }
    if(op?.kind==="file_import"){readFileImport(ownerId,op);continue;}
    if(op?.kind==="connector_write"){if(has(n.config,"pinned"))fail("Supprime l’échantillon épinglé avant une vraie écriture de connecteur.");preflightConnectorWrite(ownerId,parseConnectorWriteOp(op));continue;}
    if (op?.kind !== "connector_read") continue;
    try { preflightConnectorRead(ownerId, parseConnectorReadOp(op)); } catch (e) { fail(`Le bloc « ${n.label} » : ${(e as Error).message.replace(/^Lecture de connecteur : /, "")}`); }
  }
  return plan;
}

/** « Réutiliser un workflow » : le workflow appelé doit être à toi, différent de celui-ci, et ne contenir que du traitement de données (aucun appel, aucune écriture, aucun autre sous-workflow). Pas de boucle possible, pas d'approbation imbriquée. */
function subworkflowOf(parent: WorkflowDraft, ownerId: string, op: Record<string, unknown>, label: string): { draft: WorkflowDraft; revision: number } {
  const id = String(op.draftId);
  if (id === parent.id) fail(`Le bloc « ${label} » : un workflow ne peut pas se réutiliser lui-même.`);
  const item = createWorkflowDraftStore(db).get(ownerId, id);
  if (!item) fail(`Le bloc « ${label} » : le workflow à réutiliser n'existe plus.`);
  const child = item!.draft;
  try { checkRunnable(child); } catch (e) { fail(`Le bloc « ${label} » : le workflow réutilisé n'est pas exécutable (${(e as Error).message}).`); }
  for (const n of child.nodes) {
    const o = n.kind === "action" ? (n.config?.operation as Record<string, unknown> | undefined) : undefined;
    if (n.kind === "approval") fail(`Le bloc « ${label} » : le workflow réutilisé ne doit pas contenir de validation humaine (« ${n.label} »).`);
    if (n.kind === "action" && !LOCAL_OPS.includes(String(o?.kind))) fail(`Le bloc « ${label} » : le workflow réutilisé ne doit contenir que du traitement de données (« ${n.label} » appelle un service ou un autre workflow).`);
  }
  return { draft: child, revision: item!.revision };
}

function preview(value: Json, secrets: string[]): string {
  let s = JSON.stringify(value) ?? "null";
  for (const secret of secrets) if (secret) s = s.split(secret).join("•••");
  s = maskSecrets(s, "•••").text;
  if (s.length <= PREVIEW) return s;
  // Secrets are masked on the whole text first; then a list or a text table is cut at a clean boundary so the preview stays valid JSON.
  try {
    const v = JSON.parse(s) as Json;
    if (Array.isArray(v)) { let n = v.length; while (n > 0 && JSON.stringify(v.slice(0, n)).length > PREVIEW) n = Math.floor(n * 0.8); return JSON.stringify(v.slice(0, n)); }
    if (typeof v === "string" && v.includes("\n")) { const lines = v.split("\n"); let n = lines.length; while (n > 2 && JSON.stringify(lines.slice(0, n).join("\n")).length > PREVIEW) n = Math.floor(n * 0.8); return JSON.stringify(lines.slice(0, n).join("\n")); }
  } catch { /* fall through to the plain cut */ }
  return s.slice(0, PREVIEW) + "…";
}
const sha = (v: Json) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

export interface RunOptions { source: RunSource; input?: unknown; revision: number; routineRunId?: string; fetcher?: Parameters<typeof sendRequest>[3]; deadlineMs?: number; /** Manual test « jusqu'à ce bloc » : seuls ce bloc et ceux qui le précèdent s'exécutent. */ until?: string; /** Reçoit la valeur brute du résultat (sous-workflow). */ capture?: { value?: Json } }

/** Where a run stands: enough to continue it after the owner answered a held write. */
interface RunState {
  runId: string; draft: WorkflowDraft; ownerId: string; opts: RunOptions; testStartedAt?: number;
  order: string[]; routes: Map<string, { yes: string; no: string }>; switches: Map<string, Switch>;
  results: Map<string, Json>; choices: Map<string, string>; steps: RunStep[]; total: number; calls: { n: number }; secrets: string[];
}
type Snapshot = { draft: WorkflowDraft; opts: { source: RunSource; revision: number; routineRunId?: string; /** null means the whole graph; absent only in snapshots from older releases. */ until?: string | null }; results: [string, Json][]; choices: [string, string][]; steps: RunStep[]; total: number; calls: number; heldIndex: number; secrets?: string[] };

/** Runs the graph now and returns the finished run (also stored). Never throws for a block failure: the run says it. */
export async function runWorkflow(draft: WorkflowDraft, ownerId: string, opts: RunOptions): Promise<WorkflowRun> {
  assertWorkflowOwner(draft, ownerId);
  if (opts.until !== undefined && !draft.nodes.some(n => n.id === opts.until)) fail("Bloc introuvable dans ce workflow.");
  const testing = opts.source === "test";
  const { order, routes, switches } = testing ? checkRunnable(draft) : checkRunnableFor(draft, ownerId);
  const id = newId(testing ? "wtest" : "wrun");
  const testStartedAt = testing ? now() : undefined;
  if (!testing) q.run("INSERT INTO workflow_runs (id, owner_id, draft_id, revision, source, status, started_at, routine_run_id) VALUES (?, ?, ?, ?, ?, 'running', ?, ?)",
    id, ownerId, draft.id, opts.revision, opts.source, now(), opts.routineRunId ?? null);
  return drive({ runId: id, draft, ownerId, opts, testStartedAt, order, routes, switches, results: new Map(), choices: new Map(), steps: [], total: 0, calls: { n: 0 }, secrets: [] }, 0);
}

/** The owner approved every write of a held block: the run continues after it, with what the service answered. */
export async function resumeAfterApproval(ownerId: string, runId: string, nodeId: string, snap: Snapshot, outputs: Json[], answerSecrets: string[], fetcher?: RunOptions["fetcher"], failure?: string): Promise<void> {
  const run = q.get<{ status: string }>("SELECT status FROM workflow_runs WHERE owner_id = ? AND id = ?", ownerId, runId);
  if (!run || run.status !== "awaiting_approval") return; // already closed (replaced, expired…): nothing to resume
  const draft = snap.draft;
  assertWorkflowOwner(draft, ownerId);
  // A pre-upgrade manual snapshot cannot distinguish full execution from a target preview.
  // Stop explicitly, retaining the audit record, rather than potentially executing out-of-scope actions.
  const { until, ...resumeOpts } = snap.opts;
  if (snap.opts.source === "test") { closeRun(ownerId,runId,nodeId,"Un test sans envoi ne peut pas reprendre une validation réelle."); return; }
  if ((snap.opts.source === "manual" && !has(snap.opts, "until")) ||
      (until !== undefined && until !== null && (typeof until !== "string" || !draft.nodes.some(n => n.id === until)))) {
    closeRun(ownerId, runId, nodeId, "Périmètre de l'exécution introuvable : la suite n'a pas été exécutée. Vérifie les étapes précédentes avant de relancer.");
    return;
  }
  const { order, routes, switches } = checkRunnableFor(draft, ownerId);
  const node = draft.nodes.find((n) => n.id === nodeId)!;
  const secrets = [...(snap.secrets ?? []), ...answerSecrets];
  const each = !!node.config?.each;
  const calls = snap.calls;
  const value: Json = failure !== undefined ? { error: { message: preview(failure, secrets).replace(/^"|"$/g, "") } } : (each ? outputs : outputs[0]) ?? null;
  const results = new Map<string, Json>(snap.results); results.set(nodeId, value);
  const t0 = now();
  const steps = [...snap.steps, { nodeId, label: node.label, kind: node.kind, status: failure !== undefined ? "error" as const : "ok" as const, ...(failure !== undefined ? { ignored: true, error: (value as { error: { message: string } }).error.message } : {}), startedAt: t0, ms: 0, output: failure !== undefined ? "Erreur ignorée : le bloc suivant reçoit { error }." : node.kind === "approval" ? `Validé par toi · ${preview(value, secrets)}` : `Envoyé après ton approbation · ${preview(value, secrets)}` }];
  if (!q.run("UPDATE workflow_runs SET status = 'running', ended_at = NULL WHERE owner_id = ? AND id = ? AND status = 'awaiting_approval'", ownerId, runId).changes) return;
  await drive({ runId, draft, ownerId, opts: { ...resumeOpts, ...(typeof until === "string" ? { until } : {}), ...(fetcher ? { fetcher } : {}) }, order, routes, switches, results, choices: new Map(snap.choices), steps, total: snap.total + Buffer.byteLength(JSON.stringify(value)), calls: { n: calls }, secrets }, snap.heldIndex + 1);
}

async function drive(st: RunState, from: number): Promise<WorkflowRun> {
  const { runId: id, draft, ownerId, opts, order, routes, switches, results, choices, steps, calls } = st;
  const byId = new Map(draft.nodes.map((n) => [n.id, n]));
  const parents = new Map(draft.nodes.map((n) => [n.id, [] as string[]]));
  for (const e of draft.edges) parents.get(e.target)!.push(e.source);
  const sinks = new Set(draft.nodes.filter((n) => !draft.edges.some((e) => e.source === n.id)).map((n) => n.id));
  const secrets = st.secrets;
  // « Exécuter jusqu'à ce bloc » : le bloc visé et ses ancêtres seulement ; les autres sont sautés.
  let needed: Set<string> | null = null;
  if (opts.until) {
    needed = new Set([opts.until]);
    for (let grown = true; grown;) { grown = false; for (const e of draft.edges) if (needed.has(e.target) && !needed.has(e.source)) { needed.add(e.source); grown = true; } }
  }
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), opts.deadlineMs ?? RUN_LIMITS.ms);
  let total = st.total;
  let error = "";
  let held = false;
  try {
    for (let idx = from; idx < order.length; idx++) {
      const nodeId = order[idx]!;
      const node = byId.get(nodeId)!;
      const incoming = [...parents.get(nodeId)!].sort();
      const active = incoming.filter((p) => results.has(p) && (!choices.has(p) || choices.get(p) === nodeId));
      if (needed && !needed.has(nodeId)) { steps.push({ nodeId, label: node.label, kind: node.kind, status: "skipped", startedAt: now(), ms: 0 }); continue; }
      if (error || held || (incoming.length && !active.length)) { steps.push({ nodeId, label: node.label, kind: node.kind, status: "skipped", startedAt: now(), ms: 0 }); continue; }
      const inputs = active.map((p) => results.get(p)!);
      const t0 = now();
      const step: RunStep = { nodeId, label: node.label, kind: node.kind, status: "ok", startedAt: t0, ms: 0 };
      try {
        if (deadline.signal.aborted) fail("Temps maximal du workflow atteint (5 minutes).");
        const named: Record<string, Json> = Object.create(null); for (const [nid, v] of results) named[byId.get(nid)!.label.trim()] = v;
        const sourceOutputs=workflowActiveSources(draft.edges,nodeId,results,steps,choices);
        // Données épinglées : en exécution manuelle seulement, le bloc ne s'exécute pas (aucun appel, aucune écriture) et rend la sortie épinglée.
        const off = node.kind === "action" && node.config?.disabled === true;
        const pinned = !off && (opts.source === "manual" || opts.source === "test") && node.kind === "action" && node.config && has(node.config, "pinned");
        if (off) step.output = "Bloc désactivé : il n'est pas exécuté, les données passent sans changement";
        if (pinned) { step.pinned = true; step.output = "Données épinglées : le bloc n'a pas été exécuté"; }
        const testing = opts.source === "test";
        if (testing) {
          const supplied = node.kind === "trigger" ? boundedJson(opts.input !== undefined ? opts.input : has(node.config,"input") ? node.config!.input : {}) : inputs.length === 1 ? inputs[0]! : inputs;
          step.input = preview(supplied,secrets);
          const op = node.kind === "action" ? node.config?.operation as Record<string,unknown> | undefined : undefined;
          if (!off && !pinned && node.kind === "action" && op?.kind !== "subworkflow" && op?.kind!=="file_import" && !LOCAL_OPS.includes(String(op?.kind))) {
            throw new MissingTestSample("Épingle un échantillon de réponse dans les paramètres du bloc pour le tester sans envoi.");
          }
        }
        const joinOp = node.kind === "action" && (node.config?.operation as Record<string,unknown> | undefined)?.kind === "join" ? node.config!.operation : undefined;
        const simulatedGate = testing && node.kind === "approval";
        if (simulatedGate) { step.simulated = true; step.output = "Validation simulée : aucune demande envoyée"; }
        const value = simulatedGate ? (inputs.length === 1 ? inputs[0]! : inputs) : off ? (inputs.length === 1 ? inputs[0]! : inputs) : pinned ? JSON.parse(JSON.stringify(node.config!.pinned)) as Json : joinOp ? evaluateWorkflowData(Object.fromEntries(active.filter(id=>Object.prototype.hasOwnProperty.call(sourceOutputs,id)).map(id=>[id,sourceOutputs[id]!])),joinOp) : await runNode(node, inputs, opts, ownerId, routes, switches, choices, deadline.signal, step, secrets, { runId: id, draft, named, byId: sourceOutputs, calls });
        total += Buffer.byteLength(JSON.stringify(value));
        if (total > RUN_LIMITS.bytes) fail("Le workflow fait circuler plus de 512 Ko de données.");
        results.set(nodeId, value);
        if (JSON.stringify(value).length > PREVIEW) step.partial = true;
        step.fields = describeFields(value, 40, (t) => { let r = t; for (const secret of secrets) if (secret) r = r.split(secret).join("•••"); return maskSecrets(r, "•••").text; });
        step.output = step.output ? `${step.output} · ${preview(value, secrets)}` : preview(value, secrets);
      } catch (err) {
        if (err instanceof WriteHeld && opts.source !== "test") {
          step.status = "waiting"; held = true;
          step.output = err.gate ? "En attente de ta validation : la suite n'est pas encore exécutée." : `En attente de ton approbation (${err.what}) : rien n'a été envoyé.`;
          step.ms = now() - t0;
          // What is needed to continue after the answer, sealed with the first approval of this block.
          writeApprovals.attachResume(ownerId, err.approvalIds, { draft, opts: { source: opts.source, revision: opts.revision, until: opts.until ?? null, ...(opts.routineRunId ? { routineRunId: opts.routineRunId } : {}) }, results: [...results], choices: [...choices], steps: [...steps], total, calls: calls.n, heldIndex: idx, secrets: [...secrets] } satisfies Snapshot);
          steps.push(step);
          continue;
        }
        step.status = "error";
        step.error = preview((err as Error).message || "Échec du bloc.", secrets).replace(/^"|"$/g, "");
        // « Continuer malgré l'erreur » : the next blocks receive { error: { message } } and can branch on it. A write whose outcome is unknown never continues.
        if (!(err instanceof MissingTestSample) && node.config?.onError === "continue" && !step.uncertain && !step.sent && node.kind === "action") {
          step.ignored = true;
          results.set(nodeId, { error: { message: step.error } });
          step.output = "Erreur ignorée : le bloc suivant reçoit { error }.";
        } else error = `${node.label} : ${step.error}`;
      }
      step.ms = now() - t0;
      steps.push(step);
    }
  } finally { clearTimeout(timer); }
  // A requested target can be unreachable on the chosen condition branch; that is not a successful target test.
  if (opts.source === "test" && opts.until && !error && !results.has(opts.until)) error = "Le bloc ciblé n'a pas été atteint avec ces données.";
  const reached = opts.until ? [opts.until].filter((s) => results.has(s)) : [...sinks].filter((s) => results.has(s));
  const result: Json = !error && !held ? (reached.length === 1 ? results.get(reached[0]!)! : Object.fromEntries(reached.map((s) => [byId.get(s)!.label, results.get(s)!]))) : null;
  if (opts.capture && !error && !held) opts.capture.value = result;
  const status = error ? "error" : held ? "awaiting_approval" : "ok";
  const resultText = error || held ? null : preview(result, secrets);
  const resultSha = error || held ? null : sha(result);
  if (opts.source === "test") return { id,draftId:draft.id,revision:opts.revision,source:"test",status:status === "awaiting_approval" ? "error" : status,startedAt:st.testStartedAt ?? now(),endedAt:now(),steps,result:resultText,error:error.slice(0,600),resultSha256:resultSha };
  q.run("UPDATE workflow_runs SET status = ?, ended_at = ?, steps = ?, result = ?, error = ?, result_sha256 = ? WHERE id = ?",
    status, held ? null : now(), JSON.stringify(steps), resultText, error.slice(0, 600), resultSha, id);
  // Protect in-flight runs and receipt evidence until their native routine settles.
  q.run(WORKFLOW_RUN_PRUNE_SQL, ownerId, draft.id, id, ownerId, draft.id, RUN_LIMITS.keep);
  return workflowRuns.get(ownerId, id)!;
}

async function runNode(node: WorkflowNode, inputs: Json[], opts: RunOptions, ownerId: string, routes: Map<string, { yes: string; no: string }>, switches: Map<string, Switch>, choices: Map<string, string>, signal: AbortSignal, step: RunStep, secrets: string[], ctx: { runId: string; draft: WorkflowDraft; named: Record<string, Json>; byId: Record<string, Json>; calls: { n: number } }): Promise<Json> {
  if (node.kind === "trigger") {
    if (opts.input !== undefined) return boundedJson(opts.input);
    return has(node.config, "input") ? boundedJson(node.config!.input) : {};
  }
  if (inputs.length === 0) fail("Ce bloc ne reçoit aucune donnée.");
  const single = () => { if (inputs.length !== 1) fail("Ce bloc reçoit plusieurs entrées : ajoute un bloc « Fusionner » avant lui."); return inputs[0]!; };
  if (node.kind === "condition") {
    const value = single();
    const sw = switches.get(node.id);
    if (sw) {
      const idx = firstMatchingCase(value, (node.config!.cases as Record<string, unknown>[]).map((c) => c.test));
      choices.set(node.id, idx >= 0 ? sw.targets[idx]! : sw.fallback);
      step.output = idx >= 0 ? `Cas ${idx + 1}` : sw.fallback ? "Sinon" : "Aucun cas : rien ne suit";
      return value;
    }
    const verdict = evaluateWorkflowData(value, { kind: "condition", test: node.config!.test });
    const route = routes.get(node.id);
    if (route) { choices.set(node.id, verdict === true ? route.yes : route.no); step.output = verdict === true ? "Branche VRAI" : "Branche FAUX"; return value; }
    return verdict;
  }
  if (node.kind === "action") {
    const op = node.config!.operation as Record<string, unknown>;
    // Belt-and-braces at the dispatch boundary: no test-mode request can reach HTTP or connector execution.
    if (opts.source === "test" && ["http","connector_read"].includes(String(op.kind))) throw new MissingTestSample("Épingle un échantillon de réponse dans les paramètres du bloc pour le tester sans envoi.");
    if (op.kind === "file_import") { single(); const value=readFileImport(ownerId,op);step.read=true;return value; }
    if(op.kind==="artifact_record") {
      if(opts.source==="test")throw new MissingTestSample("Épingle un résultat fictif pour tester sans accès aux données locales.");
      const record=parseArtifactRecordOperation(op);
      if(record.mode==="upsert"&&opts.source!=="manual"&&!localRecordGate(ctx.draft,node.id,ctx.byId))fail("La routine doit faire valider cette écriture locale juste avant par le propriétaire.");
      if(++ctx.calls.n>RUN_LIMITS.calls||signal.aborted)fail("Limite ou arrêt du workflow atteint.");
      const out=runArtifactRecord(ownerId,record,single());
      step.read=record.mode==="get";
      return out;
    }
    if (op.kind === "http") {
      const each = node.config!.each as { max?: number } | undefined;
      if (each) {
        // « Pour chaque élément » : one request per item of the list, in order. Every request is built first (a bad item fails before anything is sent).
        const list = single();
        if (!Array.isArray(list)) fail("« Pour chaque élément » attend une liste en entrée.");
        const items = list as Json[];
        const max = each.max ?? RUN_LIMITS.each;
        if (items.length > max) fail(`La liste compte ${items.length} éléments : ${max} au plus par bloc.`);
        if (items.length === 0) { step.output = "Liste vide : aucun appel."; return []; }
        if (ctx.calls.n + items.length > RUN_LIMITS.calls) fail(`Au plus ${RUN_LIMITS.calls} appels par exécution.`);
        const reqs = items.map((item, i) => { try { return resolveRequest(op, item, ctx.named, ctx.byId); } catch (e) { return fail(`Élément ${i + 1} : ${(e as Error).message}`); } });
        if (reqs.some(isWriteRequest) && opts.source !== "manual") {
          if (writeApprovals.pendingCount(ownerId) - writeApprovals.freedBy(ownerId, ctx.draft.id, node.id, ctx.runId, reqs) + reqs.length > WRITE_APPROVAL.maxPending) fail(`${reqs.length} écritures à approuver dépasseraient la limite de ${WRITE_APPROVAL.maxPending} en attente : réponds d'abord aux écritures en attente.`);
          ctx.calls.n += reqs.length; // held writes count toward the run's call cap; the resume keeps the total
          const held = reqs.map((r, seq) => writeApprovals.hold(ownerId, { draftId: ctx.draft.id, revision: opts.revision, nodeId: node.id, nodeLabel: node.label, runId: ctx.runId, source: opts.source, seq }, r));
          throw new WriteHeld(held.map((h) => h.id), `${reqs.length} écritures vers ${new URL(reqs[0]!.url).host}`);
        }
        const outs: Json[] = [];
        for (let i = 0; i < reqs.length; i++) {
          ctx.calls.n++;
          const out = await sendRequest(ownerId, reqs[i]!, signal, opts.fetcher);
          secrets.push(...out.secrets);
          if (out.uncertain) step.uncertain = true;
          if (out.failed) { if (i) step.sent = i; fail(`Élément ${i + 1}/${reqs.length} : ${out.failed}${i && isWriteRequest(reqs[i]!) ? ` (${i} déjà envoyé${i > 1 ? "s" : ""} : rien n'est rejoué)` : ""}`); }
          outs.push(out.output);
        }
        step.output = `${outs.length} appel(s)`;
        return outs;
      }
      const req = resolveRequest(op, single(), ctx.named, ctx.byId);
      if (req.op.pagination) {
        step.attempts = [];
        return sendPaginatedRead(ownerId, req, out => { secrets.push(...out.secrets); step.attempts!.push(...out.attempts.map(a=>({...a,error:a.error?"Échec de lecture":null}))); }, () => { if (++ctx.calls.n > RUN_LIMITS.calls) fail(`Au plus ${RUN_LIMITS.calls} appels par exécution.`); }, signal, opts.fetcher);
      }
      if (++ctx.calls.n > RUN_LIMITS.calls) fail(`Au plus ${RUN_LIMITS.calls} appels par exécution.`);
      // Nobody is watching a scheduled / web-address / event run: a write waits for the owner's answer (workflow-write-approvals.ts).
      if (isWriteRequest(req) && opts.source !== "manual") {
        const a = writeApprovals.hold(ownerId, { draftId: ctx.draft.id, revision: opts.revision, nodeId: node.id, nodeLabel: node.label, runId: ctx.runId, source: opts.source }, req);
        throw new WriteHeld([a.id], `${req.op.method} ${new URL(req.url).host}`);
      }
      const out = await sendRequest(ownerId, req, signal, opts.fetcher);
      secrets.push(...out.secrets);
      step.attempts = out.attempts;
      if (out.uncertain) step.uncertain = true;
      if (out.failed) fail(out.failed);
      return out.output;
    }
    if (op.kind === "subworkflow") {
      const { draft: child, revision } = subworkflowOf(ctx.draft, ownerId, op, node.label);
      const capture: { value?: Json } = {};
      const sub = await runWorkflow(child, ownerId, { source: opts.source, revision, input: single(), capture, deadlineMs: Math.max(1000, RUN_LIMITS.ms) });
      if (sub.status !== "ok") fail(`Sous-workflow « ${child.nodes[0]?.label ?? child.id} » : ${sub.error || "échec"}`);
      step.output = "Workflow réutilisé exécuté";
      return capture.value ?? null;
    }
    if(op.kind==="connector_write"){
      if(opts.source==="test")throw new MissingTestSample("Épingle un résultat d'écriture fictif pour tester sans envoi.");
      const write=parseConnectorWriteOp(op);
      if(++ctx.calls.n>RUN_LIMITS.calls)fail("Limite d'appels dépassée.");
      const at={draftId:ctx.draft.id,revision:opts.revision,nodeId:node.id,nodeLabel:node.label,runId:ctx.runId,source:opts.source};
      const pin=prepareConnectorWrite(ownerId,at,write,fillJson(write.input,single(),ctx.named,ctx.byId));
      const approval=writeApprovals.holdConnectorWrite(ownerId,at,pin);
      throw new WriteHeld([approval.id],"écriture native");
    }
    if (op.kind === "connector_read") {
      const read = parseConnectorReadOp(op);
      const out = await runConnectorRead(ownerId, read, fillJson(read.input, single(), ctx.named, ctx.byId) as Record<string, Json>, node.label, signal);
      step.read = true;
      return out;
    }
    if (op.kind === "merge" && inputs.length > 1) return evaluateWorkflowData(inputs, op);
    return evaluateWorkflowData(single(), op);
  }
  if (node.kind === "report") return inputs.length === 1 ? inputs[0]! : inputs;
  if (node.kind === "approval") {
    if (opts.source === "test") throw new Error("Aucune validation réelle pendant un test.");
    // « Validation humaine » : a pause in every run (the block exists to ask). What reached it is held, then passed on as is once validated.
    const value: Json = inputs.length === 1 ? inputs[0]! : inputs;
    const a = writeApprovals.holdGate(ownerId, { draftId: ctx.draft.id, revision: opts.revision, nodeId: node.id, nodeLabel: node.label, runId: ctx.runId, source: opts.source }, value, preview(value, secrets));
    throw new WriteHeld([a.id], GATE_METHOD, true);
  }
  return fail("Bloc non pris en charge.");
}

type Row = { id: string; draft_id: string; revision: number; source: RunSource; status: WorkflowRun["status"]; started_at: number; ended_at: number | null; steps: string; result: string | null; error: string; result_sha256: string | null };
const toRun = (r: Row): WorkflowRun => ({ id: r.id, draftId: r.draft_id, revision: r.revision, source: r.source, status: r.status, startedAt: r.started_at, endedAt: r.ended_at ?? null, steps: JSON.parse(r.steps) as RunStep[], result: r.result, error: r.error, resultSha256: r.result_sha256 });
export const workflowRuns = {
  list: (ownerId: string, draftId: string, limit = 20): WorkflowRun[] => { writeApprovals.reconcile(); return q.all<Row>("SELECT * FROM workflow_runs WHERE owner_id = ? AND draft_id = ? ORDER BY started_at DESC LIMIT ?", ownerId, draftId, Math.min(50, Math.max(1, limit))).map(toRun); },
  get: (ownerId: string, id: string): WorkflowRun | null => { writeApprovals.reconcile(); const r = q.get<Row>("SELECT * FROM workflow_runs WHERE owner_id = ? AND id = ?", ownerId, id); return r ? toRun(r) : null; },
  byRoutineRun: (ownerId: string, routineRunId: string): WorkflowRun | null => { const r = q.get<Row>("SELECT * FROM workflow_runs WHERE owner_id = ? AND routine_run_id = ?", ownerId, routineRunId); return r ? toRun(r) : null; },
};
