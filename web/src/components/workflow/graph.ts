/**
 * Workflow Studio — the editor's pure logic (no React, no DOM): add / move / connect / delete nodes, undo / redo,
 * auto-layout, import / export JSON, readiness issues, keyboard navigation and the live run status of each node.
 * Tested by web/scripts/workflow-editor.test.mjs. The node registry is shared with the server
 * (server/src/clientshared/workflownodes.ts), so the editor and the engine agree on types, fields and outputs.
 */
import { defaultConfig, handlesOf, isTriggerType, nodeDef, validateNodeConfig, LEGACY_KIND_TYPES } from "../../../../server/src/clientshared/workflownodes.ts";

export interface EditorNode { id: string; type: string; label: string; config: Record<string, unknown>; position: { x: number; y: number } }
export interface EditorEdge { id: string; source: string; target: string; sourceHandle?: string }
export interface EditorGraph { name: string; nodes: EditorNode[]; edges: EditorEdge[] }
export interface DraftLike { id: string; ownerId: string; version: 1; status: "draft"; name?: string; description?: string; settings?: Record<string, unknown>; nodes: { id: string; kind: string; type?: string; label: string; config?: Record<string, unknown>; position?: { x: number; y: number } }[]; edges: EditorEdge[] }

export const COL = 280;
export const ROW = 150;
export const MAX_NODES = 100;
let seq = 0;
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const clone = <T>(v: T): T => structuredClone(v);
const handleOf = (g: EditorGraph, e: EditorEdge) => e.sourceHandle ?? handlesOf(g.nodes.find((n) => n.id === e.source)?.type ?? "", g.nodes.find((n) => n.id === e.source)?.config)[0] ?? "out";

// ── Draft ⇄ editor graph ────────────────────────────────────────────────────────────────────────────────────────
export function fromDraft(d: DraftLike): EditorGraph {
  const g: EditorGraph = {
    name: d.name ?? d.nodes[0]?.label ?? "Workflow",
    nodes: d.nodes.map((n) => ({ id: n.id, type: n.type ?? LEGACY_KIND_TYPES[n.kind] ?? "trigger.manual", label: n.label, config: clone(n.config ?? {}), position: n.position ? { ...n.position } : { x: NaN, y: NaN } })),
    edges: d.edges.map((e) => ({ ...e })),
  };
  return g.nodes.some((n) => !Number.isFinite(n.position.x)) ? autoLayout(g) : g;
}
export function toDraft(g: EditorGraph, base: Pick<DraftLike, "id" | "ownerId"> & Partial<DraftLike>): DraftLike {
  return {
    ...(base.settings ? { settings: base.settings } : {}), ...(base.description ? { description: base.description } : {}),
    id: base.id, ownerId: base.ownerId, version: 1, status: "draft", name: g.name.slice(0, 120) || "Workflow",
    nodes: g.nodes.map((n) => ({ id: n.id, kind: nodeDef(n.type)?.category ?? "logic", type: n.type, label: n.label.trim() || n.type, config: n.config, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })),
    edges: g.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}) })),
  };
}

// ── Edits (each returns a new graph; the input is never changed) ────────────────────────────────────────────────
export type EditResult = { graph: EditorGraph; error?: "trigger" | "full" | "self" | "cycle" | "duplicate" | "handle" | "intoTrigger" | "missing"; id?: string };

export function addNode(g: EditorGraph, type: string, o: { label: string; position?: { x: number; y: number }; after?: string; id?: string }): EditResult {
  if (!nodeDef(type)) return { graph: g, error: "missing" };
  if (g.nodes.length >= MAX_NODES) return { graph: g, error: "full" };
  if (isTriggerType(type) && g.nodes.some((n) => isTriggerType(n.type))) return { graph: g, error: "trigger" };
  const after = o.after ? g.nodes.find((n) => n.id === o.after) : undefined;
  const position = o.position ?? (after ? { x: after.position.x + COL, y: after.position.y } : freeSpot(g));
  const id = o.id ?? newId("n");
  let graph: EditorGraph = { ...g, nodes: [...g.nodes, { id, type, label: o.label, config: defaultConfig(type), position }] };
  if (after && handlesOf(after.type, after.config).length) {
    const r = connect(graph, after.id, handlesOf(after.type, after.config)[0]!, id);
    if (!r.error) graph = r.graph;
  }
  return { graph, id };
}

/** A free place to the right of everything. */
export function freeSpot(g: EditorGraph): { x: number; y: number } {
  if (!g.nodes.length) return { x: 0, y: 0 };
  const maxX = Math.max(...g.nodes.map((n) => n.position.x));
  return { x: maxX + COL, y: Math.min(...g.nodes.filter((n) => n.position.x === maxX).map((n) => n.position.y)) };
}

export function removeNodes(g: EditorGraph, ids: string[]): EditorGraph {
  const gone = new Set(ids);
  return { ...g, nodes: g.nodes.filter((n) => !gone.has(n.id)), edges: g.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)) };
}
export const removeEdge = (g: EditorGraph, id: string): EditorGraph => ({ ...g, edges: g.edges.filter((e) => e.id !== id) });

export function moveNode(g: EditorGraph, id: string, to: { x: number; y: number }): EditorGraph {
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, position: { x: Math.round(to.x), y: Math.round(to.y) } } : n)) };
}
export function nudge(g: EditorGraph, id: string, dx: number, dy: number): EditorGraph {
  const n = g.nodes.find((x) => x.id === id);
  return n ? moveNode(g, id, { x: n.position.x + dx, y: n.position.y + dy }) : g;
}
export function updateNode(g: EditorGraph, id: string, patch: Partial<Pick<EditorNode, "label" | "config">>): EditorGraph {
  let graph: EditorGraph = { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, ...patch, config: patch.config ? { ...patch.config } : n.config } : n)) };
  // A switch that lost cases loses the edges of the outputs that no longer exist.
  const n = graph.nodes.find((x) => x.id === id);
  if (n) { const hs = new Set(handlesOf(n.type, n.config)); graph = { ...graph, edges: graph.edges.filter((e) => e.source !== id || !e.sourceHandle || hs.has(e.sourceHandle)) }; }
  return graph;
}

/** Would an edge source → target close a cycle? */
export function reaches(g: EditorGraph, from: string, to: string): boolean {
  const seen = new Set<string>(), stack = [from];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of g.edges) if (e.source === id) stack.push(e.target);
  }
  return false;
}

export function connect(g: EditorGraph, source: string, handle: string | undefined, target: string, id?: string): EditResult {
  const s = g.nodes.find((n) => n.id === source), t = g.nodes.find((n) => n.id === target);
  if (!s || !t) return { graph: g, error: "missing" };
  if (source === target) return { graph: g, error: "self" };
  if (isTriggerType(t.type)) return { graph: g, error: "intoTrigger" };
  const handles = handlesOf(s.type, s.config);
  const h = handle ?? handles[0];
  if (!h || !handles.includes(h)) return { graph: g, error: "handle" };
  if (g.edges.some((e) => e.source === source && e.target === target && handleOf(g, e) === h)) return { graph: g, error: "duplicate" };
  if (reaches(g, target, source)) return { graph: g, error: "cycle" };
  const edge: EditorEdge = { id: id ?? newId("e"), source, target, ...(handles.length > 1 || handle ? { sourceHandle: h } : {}) };
  return { graph: { ...g, edges: [...g.edges, edge] }, id: edge.id };
}

// ── Layout ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Layered layout: column = longest path from the roots, rows in order of appearance, centred around y = 0. */
export function autoLayout(g: EditorGraph): EditorGraph {
  const depth = new Map<string, number>();
  const incoming = new Map(g.nodes.map((n) => [n.id, 0]));
  for (const e of g.edges) incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
  const queue = g.nodes.filter((n) => !incoming.get(n.id)).map((n) => n.id);
  for (const id of queue) depth.set(id, 0);
  const left = new Map(incoming);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const e of g.edges.filter((x) => x.source === id)) {
      depth.set(e.target, Math.max(depth.get(e.target) ?? 0, (depth.get(id) ?? 0) + 1));
      left.set(e.target, (left.get(e.target) ?? 1) - 1);
      if (left.get(e.target) === 0) queue.push(e.target);
    }
  }
  const columns = new Map<number, string[]>();
  for (const n of g.nodes) { const d = depth.get(n.id) ?? 0; columns.set(d, [...(columns.get(d) ?? []), n.id]); }
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, ids] of columns) ids.forEach((id, i) => pos.set(id, { x: d * COL, y: (i - (ids.length - 1) / 2) * ROW }));
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos.get(n.id)! })) };
}

// ── Undo / redo ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface History { past: EditorGraph[]; present: EditorGraph; future: EditorGraph[] }
export const HISTORY_LIMIT = 100;
export const startHistory = (g: EditorGraph): History => ({ past: [], present: g, future: [] });
export function commit(h: History, g: EditorGraph): History {
  if (g === h.present) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: g, future: [] };
}
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) } : h);

// ── Import / export ─────────────────────────────────────────────────────────────────────────────────────────────
export const EXPORT_FORMAT = "sklubot-workflow";
export function exportJson(g: EditorGraph): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, name: g.name, nodes: g.nodes, edges: g.edges }, null, 2);
}
const ID = /^[a-zA-Z0-9_-]{1,80}$/;
export function importJson(text: string): { graph: EditorGraph } | { error: "json" | "format" | "type" } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: "json" }; }
  const r = raw as { format?: unknown; name?: unknown; nodes?: unknown; edges?: unknown };
  if (!r || r.format !== EXPORT_FORMAT || !Array.isArray(r.nodes) || !Array.isArray(r.edges) || r.nodes.length > MAX_NODES || r.edges.length > 300) return { error: "format" };
  const nodes: EditorNode[] = [];
  for (const n of r.nodes as Record<string, unknown>[]) {
    if (!n || typeof n.id !== "string" || !ID.test(n.id) || typeof n.type !== "string") return { error: "format" };
    if (!nodeDef(n.type)) return { error: "type" };
    const p = n.position as { x?: unknown; y?: unknown } | undefined;
    nodes.push({ id: n.id, type: n.type, label: String(n.label ?? n.type).slice(0, 120), config: n.config && typeof n.config === "object" && !Array.isArray(n.config) ? clone(n.config as Record<string, unknown>) : defaultConfig(n.type), position: { x: Number(p?.x) || 0, y: Number(p?.y) || 0 } });
  }
  const ids = new Set(nodes.map((n) => n.id));
  const edges: EditorEdge[] = [];
  for (const e of r.edges as Record<string, unknown>[]) {
    if (!e || typeof e.id !== "string" || !ID.test(e.id) || !ids.has(String(e.source)) || !ids.has(String(e.target))) return { error: "format" };
    edges.push({ id: e.id, source: String(e.source), target: String(e.target), ...(typeof e.sourceHandle === "string" ? { sourceHandle: e.sourceHandle } : {}) });
  }
  return { graph: { name: String(r.name ?? "Workflow").slice(0, 120), nodes, edges } };
}

// ── Readiness (what blocks « Exécuter » / « Activer ») ──────────────────────────────────────────────────────────
export type Issue = { nodeId: string; field: string; problem: string };
export function issuesOf(g: EditorGraph): Issue[] {
  const out: Issue[] = [];
  const triggers = g.nodes.filter((n) => isTriggerType(n.type));
  if (triggers.length !== 1) out.push({ nodeId: "", field: "", problem: triggers.length ? "triggers" : "noTrigger" });
  if (triggers[0]) {
    const seen = new Set([triggers[0].id]), stack = [triggers[0].id];
    while (stack.length) {
      const id = stack.pop()!;
      for (const e of g.edges) if (e.source === id && !seen.has(e.target)) { seen.add(e.target); stack.push(e.target); }
    }
    for (const n of g.nodes) if (!seen.has(n.id)) out.push({ nodeId: n.id, field: "", problem: "unreachable" });
  }
  for (const n of g.nodes) for (const p of validateNodeConfig(n.type, n.config)) out.push({ nodeId: n.id, ...p });
  return out;
}

// ── Keyboard ────────────────────────────────────────────────────────────────────────────────────────────────────
/** The nearest node in a direction (arrow keys move the focus between nodes). */
export function neighbour(g: EditorGraph, id: string, dir: "left" | "right" | "up" | "down"): string | null {
  const from = g.nodes.find((n) => n.id === id);
  if (!from) return g.nodes[0]?.id ?? null;
  let best: string | null = null, bestScore = Infinity;
  for (const n of g.nodes) {
    if (n.id === id) continue;
    const dx = n.position.x - from.position.x, dy = n.position.y - from.position.y;
    const along = dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
    const across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0) continue;
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = n.id; }
  }
  return best;
}

// ── Live run ────────────────────────────────────────────────────────────────────────────────────────────────────
export type NodeRunStatus = "idle" | "queued" | "running" | "waiting" | "done" | "failed" | "skipped";
/** Each node's status in a run (a loop body node aggregates its iterations: running > waiting > failed > done). */
export function nodeStatuses(steps: { nodeId: string; status: string }[]): Map<string, NodeRunStatus> {
  const map = (s: string): NodeRunStatus => s === "completed" ? "done" : s === "failed" || s === "cancelled" ? "failed" : s === "skipped" ? "skipped" : s === "running" ? "running" : s === "waiting_approval" || s === "sleeping" || s === "retrying" ? "waiting" : "queued";
  const rank: Record<NodeRunStatus, number> = { running: 6, waiting: 5, failed: 4, queued: 3, done: 2, skipped: 1, idle: 0 };
  const out = new Map<string, NodeRunStatus>();
  for (const s of steps) { const v = map(s.status); const cur = out.get(s.nodeId); if (!cur || rank[v] > rank[cur]) out.set(s.nodeId, v); }
  return out;
}
/** Edges that animate: from a finished node to one that runs or waits. */
export function liveEdges(g: EditorGraph, statuses: Map<string, NodeRunStatus>): Set<string> {
  const out = new Set<string>();
  for (const e of g.edges) {
    const a = statuses.get(e.source), b = statuses.get(e.target);
    if (a === "done" && (b === "running" || b === "waiting" || b === "queued")) out.add(e.id);
  }
  return out;
}
