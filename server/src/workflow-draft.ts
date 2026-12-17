/**
 * WF01 — declarative workflow draft validation.
 * This module NEVER runs a node itself: execution goes through the native chantier engine (workflow-chantier-proposal.ts).
 * Reuse existing automations.ts / scheduler.ts / flows.ts for future audited execution.
 */
export const WORKFLOW_NODE_KINDS = ["trigger", "condition", "agent", "approval", "action", "report"] as const;
export type WorkflowNodeKind = (typeof WORKFLOW_NODE_KINDS)[number];
export type WorkflowPosition = { x: number; y: number };
export const WORKFLOW_POSITION_MAX = 4000;
export type WorkflowNode = { id: string; kind: WorkflowNodeKind; label: string; config?: Record<string, unknown>; position?: WorkflowPosition; agentId?: string };
export type WorkflowEdge = { id: string; source: string; target: string };
export type WorkflowDraft = { id: string; ownerId: string; version: number; status: "draft"; nodes: WorkflowNode[]; edges: WorkflowEdge[] };
export type WorkflowValidation = { ok: boolean; errors: string[]; order: string[] };

const ID = /^[a-zA-Z0-9_-]{1,80}$/;
const kinds = new Set<string>(WORKFLOW_NODE_KINDS);
const MAX_NODES = 100;
const MAX_EDGES = 300;
export function validWorkflowPosition(value: unknown): value is WorkflowPosition {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Partial<WorkflowPosition>;
  return [p.x,p.y].every(n => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= WORKFLOW_POSITION_MAX);
}
export function moveDraftNode(draft: WorkflowDraft, id: string, position: WorkflowPosition): WorkflowDraft {
  if (!validWorkflowPosition(position) || !draft.nodes.some(n => n.id === id)) throw new Error("Invalid workflow node position.");
  return {...draft, nodes: draft.nodes.map(n => n.id === id ? {...n, position: {x:position.x,y:position.y}} : n)};
}

/** Strict validation before a draft can be saved or sent to a graph editor. */
export function validateWorkflowDraft(value: unknown): WorkflowValidation {
  const errors: string[] = [];
  const fail = (message: string) => { errors.push(message); };
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["Workflow must be an object."], order: [] };
  const draft = value as Partial<WorkflowDraft>;
  if (typeof draft.id !== "string" || !ID.test(draft.id)) fail("Invalid workflow ID.");
  if (typeof draft.ownerId !== "string" || !ID.test(draft.ownerId)) fail("Invalid owner ID.");
  if (draft.version !== 1 || draft.status !== "draft") fail("Only version 1 drafts are accepted.");
  if (!Array.isArray(draft.nodes) || draft.nodes.length < 1 || draft.nodes.length > MAX_NODES) fail("Workflow must contain 1–100 nodes.");
  if (!Array.isArray(draft.edges) || draft.edges.length > MAX_EDGES) fail("Workflow may contain at most 300 edges.");
  if (errors.length) return { ok: false, errors, order: [] };

  const nodes = draft.nodes as WorkflowNode[];
  const edges = draft.edges as WorkflowEdge[];
  const byId = new Map<string, WorkflowNode>();
  for (const n of nodes) {
    if (!n || typeof n !== "object" || typeof n.id !== "string" || !ID.test(n.id)) { fail("Invalid node ID."); continue; }
    if (byId.has(n.id)) fail(`Duplicate node: ${n.id}`);
    byId.set(n.id, n);
    if (!kinds.has(n.kind)) fail(`Invalid node kind: ${n.id}`);
    if (typeof n.label !== "string" || !n.label.trim() || n.label.length > 120) fail(`Invalid node label: ${n.id}`);
    if (n.config !== undefined && (!n.config || typeof n.config !== "object" || Array.isArray(n.config))) fail(`Invalid node config: ${n.id}`);
    if (n.position !== undefined && !validWorkflowPosition(n.position)) fail(`Invalid node position: ${n.id}`);
    if (n.agentId !== undefined && (!["agent","action","report"].includes(n.kind) || typeof n.agentId !== "string" || !ID.test(n.agentId))) fail(`Invalid agent reference: ${n.id}`);
  }
  if (nodes.filter(n => n?.kind === "trigger").length !== 1) fail("Exactly one trigger is required.");
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of byId.keys()) { outgoing.set(id, []); indegree.set(id, 0); }
  const seenEdges = new Set<string>();
  for (const e of edges) {
    if (!e || typeof e !== "object" || typeof e.id !== "string" || !ID.test(e.id)) { fail("Invalid edge ID."); continue; }
    if (seenEdges.has(e.id)) fail(`Duplicate edge: ${e.id}`);
    seenEdges.add(e.id);
    if (!byId.has(e.source) || !byId.has(e.target)) { fail(`Edge ${e.id} points to a missing node.`); continue; }
    if (e.source === e.target) { fail(`Self-loop: ${e.id}`); continue; }
    outgoing.get(e.source)!.push(e.target);
    indegree.set(e.target, indegree.get(e.target)! + 1);
  }
  const trigger = nodes.find(n => n?.kind === "trigger");
  if (trigger && (indegree.get(trigger.id) ?? 0) !== 0) fail("Trigger cannot have incoming edges.");
  const queue = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id);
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
  if (order.length !== byId.size) fail("Workflow contains a cycle. Loops require a separate bounded-loop design.");
  if (trigger) {
    const reachable = new Set<string>([trigger.id]);
    const stack = [trigger.id];
    while (stack.length) for (const target of outgoing.get(stack.pop()!) ?? []) if (!reachable.has(target)) { reachable.add(target); stack.push(target); }
    for (const id of byId.keys()) if (!reachable.has(id)) fail(`Unreachable node: ${id}`);
  }
  return { ok: errors.length === 0, errors, order: errors.length ? [] : order };
}

/** The owner is supplied by the authenticated server session, never trusted from an agent draft. */
export function assertWorkflowOwner(draft: WorkflowDraft, authenticatedUserId: string): void {
  if (!authenticatedUserId || draft.ownerId !== authenticatedUserId) throw new Error("Workflow does not belong to this account.");
}


/** Pure graph editing: refuse changes that would leave a disconnected or cyclic saved draft.
 * Existing drafts with repeated legacy pairs can still be opened; new duplicate pairs are forbidden.
 */
export function addDraftConnection(draft: WorkflowDraft, edge: WorkflowEdge): WorkflowDraft {
  if (draft.edges.some(e => e.source === edge.source && e.target === edge.target))
    throw new Error("Cette connexion existe déjà.");
  const next = { ...draft, edges: [...draft.edges, { ...edge }] };
  const result = validateWorkflowDraft(next);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return next;
}
export function removeDraftConnection(draft: WorkflowDraft, edgeId: string): WorkflowDraft {
  if (!draft.edges.some(e => e.id === edgeId)) throw new Error("Connexion introuvable.");
  const next = { ...draft, edges: draft.edges.filter(e => e.id !== edgeId) };
  const result = validateWorkflowDraft(next);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return next;
}

/** A reference grants no execution authority. Recheck eligibility at every future dispatch. */
export function assignDraftAgent(draft: WorkflowDraft, nodeId: string, agentId: string | null): WorkflowDraft {
  if (!draft.nodes.some(n => n.id === nodeId && (n.kind === "agent" || n.kind === "action" || n.kind === "report")) || (agentId !== null && !ID.test(agentId))) throw new Error("Invalid workflow agent assignment.");
  return {...draft,nodes:draft.nodes.map(n=>{
    if(n.id!==nodeId)return n;
    const {agentId: _old,...rest}=n;
    return agentId===null?rest:{...rest,agentId};
  })};
}
export function eligibleDraftAgents(draft: WorkflowDraft, eligible: (id:string)=>boolean): boolean {
  return validateWorkflowDraft(draft).ok && draft.nodes.every(n=>n.agentId===undefined||eligible(n.agentId));
}

/**
 * The one rule shared by the server and the studio: blocks of these kinds are never run by the direct runner
 * (« Exécuter maintenant », routines: workflow-runner.ts checkRunnable); they only run through « Préparer un chantier »
 * (workflow-chantier-proposal.ts). The studio reads it to say so before a launch, instead of after a refusal.
 * A human-approval block (« approval ») is run directly as a pause: the run waits for the owner's « valider » / « refuser »
 * (workflow-write-approvals.ts holdGate), then continues with what reached the block. In a graph that also has an agent
 * block, the whole graph still goes through a chantier, where the same block becomes an owner gate.
 */
export const CHANTIER_ONLY_KINDS: readonly WorkflowNodeKind[] = ["agent"];
export const isChantierOnlyKind = (kind: WorkflowNodeKind): boolean => CHANTIER_ONLY_KINDS.includes(kind);
/** How a saved graph runs: "direct" (data and HTTP blocks: run now, routines) or "chantier" (with its blocking nodes). */
export function workflowExecutionMode(draft: Pick<WorkflowDraft, "nodes">): { mode: "direct" | "chantier"; chantierOnly: WorkflowNode[] } {
  const chantierOnly = draft.nodes.filter((n) => isChantierOnlyKind(n.kind));
  return { mode: chantierOnly.length ? "chantier" : "direct", chantierOnly };
}
