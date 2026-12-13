/**
 * WF02 — typed workflow graph: structure checks (save) and readiness checks (activate / run).
 *
 * A draft may be incomplete while the owner edits it: structural problems (bad ids, missing nodes, cycles, a second
 * trigger, a handle the node does not have) refuse the save; config problems (a required field left empty) are
 * "issues" that only block running and activation. Pure: no database, no network.
 *
 * Loops are bounded and explicit: a `logic.loop` node's "each" handle opens a body (every node reachable from it) that
 * runs once per item, at most `maxIterations` times; the body may not lead back outside, and loops do not nest. The
 * graph itself stays acyclic.
 */
import { handlesOf, isTriggerType, LEGACY_KIND_TYPES, nodeDef, validateNodeConfig, type WorkflowCategory } from "./clientshared/workflownodes.js";

export const WORKFLOW_NODE_KINDS = ["trigger", "condition", "agent", "approval", "action", "report", "logic", "data", "app", "human", "social", "design"] as const;
export type WorkflowNodeKind = (typeof WORKFLOW_NODE_KINDS)[number];
export type WorkflowNode = { id: string; kind: WorkflowNodeKind; type?: string; label: string; config?: Record<string, unknown>; position?: { x: number; y: number } };
export type WorkflowEdge = { id: string; source: string; target: string; sourceHandle?: string };
export type WorkflowSettings = { maxDurationSec?: number; maxSteps?: number };
export type WorkflowDraft = { id: string; ownerId: string; version: 1; status: "draft"; name?: string; description?: string; settings?: WorkflowSettings; nodes: WorkflowNode[]; edges: WorkflowEdge[] };
export type WorkflowIssue = { nodeId: string; field: string; problem: string };
export type WorkflowValidation = { ok: boolean; errors: string[]; order: string[]; issues: WorkflowIssue[] };

const ID = /^[a-zA-Z0-9_-]{1,80}$/;
const kinds = new Set<string>(WORKFLOW_NODE_KINDS);
export const MAX_NODES = 100;
export const MAX_EDGES = 300;
export const DEFAULT_MAX_DURATION_SEC = 86400;
export const MAX_DURATION_SEC = 7 * 86400;
export const DEFAULT_MAX_STEPS = 300;
export const MAX_STEPS = 1000;

/** The registry type of a node (PR #128 drafts had only a kind). */
export const typeOf = (n: Pick<WorkflowNode, "kind" | "type">): string => n.type ?? LEGACY_KIND_TYPES[n.kind] ?? "";
/** The kind stored with a typed node: its category. */
export const kindOfType = (type: string): WorkflowCategory | undefined => nodeDef(type)?.category;

const LEGACY_CATEGORY: Record<string, WorkflowCategory> = { condition: "logic", approval: "human", action: "app" };
const categoryOfKind = (k: string): string => LEGACY_CATEGORY[k] ?? k;

/** The out handle an edge leaves from (the node's first handle when not named). */
export const handleOf = (e: WorkflowEdge, source: WorkflowNode | undefined): string => e.sourceHandle ?? (source ? handlesOf(typeOf(source), source.config)[0] ?? "out" : "out");

/** Every node in the body of each loop (loop id → body node ids). */
export function loopBodies(nodes: WorkflowNode[], edges: WorkflowEdge[]): Map<string, Set<string>> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, Set<string>>();
  for (const loop of nodes.filter((n) => typeOf(n) === "logic.loop")) {
    const body = new Set<string>();
    const stack = edges.filter((e) => e.source === loop.id && handleOf(e, loop) === "each").map((e) => e.target);
    while (stack.length) {
      const id = stack.pop()!;
      if (body.has(id) || id === loop.id || !byId.has(id)) continue;
      body.add(id);
      for (const e of edges) if (e.source === id) stack.push(e.target);
    }
    out.set(loop.id, body);
  }
  return out;
}

/** Strict structure validation before a draft can be saved, plus the config issues that block a run. */
export function validateWorkflowGraph(value: unknown): WorkflowValidation {
  const errors: string[] = [];
  const issues: WorkflowIssue[] = [];
  const fail = (message: string) => { errors.push(message); };
  const done = (): WorkflowValidation => ({ ok: errors.length === 0, errors, order: [], issues });
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["Workflow must be an object."], order: [], issues };
  const draft = value as Partial<WorkflowDraft>;
  if (typeof draft.id !== "string" || !ID.test(draft.id)) fail("Invalid workflow ID.");
  if (typeof draft.ownerId !== "string" || !ID.test(draft.ownerId)) fail("Invalid owner ID.");
  if (draft.version !== 1 || draft.status !== "draft") fail("Only version 1 drafts are accepted.");
  if (draft.name !== undefined && (typeof draft.name !== "string" || draft.name.length > 120)) fail("Invalid workflow name.");
  if (draft.description !== undefined && (typeof draft.description !== "string" || draft.description.length > 1000)) fail("Invalid workflow description.");
  if (draft.settings !== undefined) {
    const st = draft.settings;
    if (!st || typeof st !== "object" || Array.isArray(st)) fail("Invalid workflow settings.");
    else {
      if (st.maxDurationSec !== undefined && !(Number.isSafeInteger(st.maxDurationSec) && st.maxDurationSec >= 10 && st.maxDurationSec <= MAX_DURATION_SEC)) fail("Invalid time limit.");
      if (st.maxSteps !== undefined && !(Number.isSafeInteger(st.maxSteps) && st.maxSteps >= 1 && st.maxSteps <= MAX_STEPS)) fail("Invalid step limit.");
    }
  }
  if (!Array.isArray(draft.nodes) || draft.nodes.length < 1 || draft.nodes.length > MAX_NODES) fail("Workflow must contain 1–100 nodes.");
  if (!Array.isArray(draft.edges) || draft.edges.length > MAX_EDGES) fail("Workflow may contain at most 300 edges.");
  if (errors.length) return done();

  const nodes = draft.nodes as WorkflowNode[];
  const edges = draft.edges as WorkflowEdge[];
  const byId = new Map<string, WorkflowNode>();
  for (const n of nodes) {
    if (!n || typeof n !== "object" || typeof n.id !== "string" || !ID.test(n.id)) { fail("Invalid node ID."); continue; }
    if (byId.has(n.id)) fail(`Duplicate node: ${n.id}`);
    byId.set(n.id, n);
    if (!kinds.has(n.kind)) fail(`Invalid node kind: ${n.id}`);
    if (n.type !== undefined && (typeof n.type !== "string" || !nodeDef(n.type))) fail(`Unknown node type: ${n.id}`);
    else if (kinds.has(n.kind) && nodeDef(typeOf(n)) && categoryOfKind(n.kind) !== nodeDef(typeOf(n))!.category) fail(`Node kind and type disagree: ${n.id}`);
    if (typeof n.label !== "string" || !n.label.trim() || n.label.length > 120) fail(`Invalid node label: ${n.id}`);
    if (n.config !== undefined && (!n.config || typeof n.config !== "object" || Array.isArray(n.config))) fail(`Invalid node config: ${n.id}`);
    if (n.position !== undefined && (!n.position || typeof n.position !== "object" || !Number.isFinite(n.position.x) || !Number.isFinite(n.position.y) || Math.abs(n.position.x) > 1e5 || Math.abs(n.position.y) > 1e5)) fail(`Invalid node position: ${n.id}`);
  }
  const triggers = nodes.filter((n) => n && isTriggerType(typeOf(n)));
  if (triggers.length !== 1) fail("Exactly one trigger is required.");
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of byId.keys()) { outgoing.set(id, []); indegree.set(id, 0); }
  const seenEdges = new Set<string>();
  const seenLinks = new Set<string>();
  for (const e of edges) {
    if (!e || typeof e !== "object" || typeof e.id !== "string" || !ID.test(e.id)) { fail("Invalid edge ID."); continue; }
    if (seenEdges.has(e.id)) fail(`Duplicate edge: ${e.id}`);
    seenEdges.add(e.id);
    if (!byId.has(e.source) || !byId.has(e.target)) { fail(`Edge ${e.id} points to a missing node.`); continue; }
    if (e.source === e.target) { fail(`Self-loop: ${e.id}`); continue; }
    const source = byId.get(e.source)!;
    if (e.sourceHandle !== undefined && (typeof e.sourceHandle !== "string" || !handlesOf(typeOf(source), source.config).includes(e.sourceHandle))) fail(`Edge ${e.id} leaves from an unknown output.`);
    if (handlesOf(typeOf(source), source.config).length === 0) fail(`Node ${source.id} has no output.`);
    const link = `${e.source}>${handleOf(e, source)}>${e.target}`;
    if (seenLinks.has(link)) fail(`Duplicate connection: ${e.id}`);
    seenLinks.add(link);
    outgoing.get(e.source)!.push(e.target);
    indegree.set(e.target, indegree.get(e.target)! + 1);
  }
  const trigger = triggers[0];
  if (trigger && (indegree.get(trigger.id) ?? 0) !== 0) fail("Trigger cannot have incoming edges.");
  if (errors.length) return done();

  const queue = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    order.push(id);
    for (const target of outgoing.get(id) ?? []) {
      const remaining = indegree.get(target)! - 1;
      indegree.set(target, remaining);
      if (remaining === 0) queue.push(target);
    }
  }
  if (order.length !== byId.size) fail("Workflow contains a cycle. Use a bounded loop node instead.");
  if (trigger) {
    const reachable = new Set<string>([trigger.id]);
    const stack = [trigger.id];
    while (stack.length) for (const t of outgoing.get(stack.pop()!) ?? []) if (!reachable.has(t)) { reachable.add(t); stack.push(t); }
    for (const id of byId.keys()) if (!reachable.has(id)) fail(`Unreachable node: ${id}`);
  }
  const bodies = loopBodies(nodes, edges);
  const inBody = new Map<string, string>();
  for (const [loop, body] of bodies) for (const id of body) {
    if (inBody.has(id)) fail(`Node ${id} is in two loops.`);
    inBody.set(id, loop);
    if (typeOf(byId.get(id)!) === "logic.loop") fail(`Loops cannot be nested: ${id}`);
  }
  for (const e of edges) {
    const a = inBody.get(e.source), b = inBody.get(e.target);
    if (a && a !== b) fail(`A loop body cannot lead outside its loop: ${e.id}`);
    if (b && a !== b && !(e.source === b && handleOf(e, byId.get(e.source)) === "each")) fail(`A loop body is entered only from its loop: ${e.id}`);
  }
  for (const n of nodes) for (const p of validateNodeConfig(typeOf(n), n.config ?? {})) issues.push({ nodeId: n.id, field: p.field, problem: p.problem });
  return { ok: errors.length === 0, errors, order: errors.length ? [] : order, issues };
}
