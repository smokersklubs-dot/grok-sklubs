/**
 * The Workflow Studio canvas (@xyflow/react, MIT): drag from the palette, connect outputs to inputs, zoom, minimap,
 * animated edges while a run moves through them. Keyboard: Tab / arrows move between nodes, Shift+arrows move the
 * focused node, Delete removes it, Enter opens it in the inspector, Ctrl+Z / Ctrl+Shift+Z undo / redo. Connecting
 * without a mouse is done from the inspector (« Relier à… »). Pure graph edits live in graph.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge, type NodeChangeset, type EdgeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useT, type Key } from "../../i18n";
import type { Bot } from "../../types";
import { connect, liveEdges, moveNode, neighbour, nudge, removeEdge, removeNodes, type EditorGraph, type Issue, type NodeRunStatus } from "./graph";
import { handleLabelKey, WorkflowNodeCard, type WfFlowNode } from "./WorkflowNodeCard";

export const DRAG_TYPE = "application/x-sklubot-workflow-node";
/** Node width (workflow.css .wf-node): in right-to-left languages the canvas is mirrored, so the flow reads from the right. */
const NODE_W = 236;
const mirror = (rtl: boolean, p: { x: number; y: number }) => (rtl ? { x: -p.x - NODE_W, y: p.y } : p);
const nodeTypes = { wf: WorkflowNodeCard };

export interface CanvasProps {
  graph: EditorGraph;
  statuses: Map<string, NodeRunStatus>;
  issues: Issue[];
  bots: Record<string, Bot>;
  selected: string | null;
  rtl: boolean;
  onSelect(id: string | null): void;
  /** commit: false while a node is being dragged (one undo step per drag). */
  onChange(g: EditorGraph, commit: boolean): void;
  onDropType(type: string, position: { x: number; y: number }): void;
  onNotice(key: Key): void;
  onUndo(): void;
  onRedo(): void;
}

function Canvas(p: CanvasProps) {
  const t = useT();
  const flow = useReactFlow();
  const wrap = useRef<HTMLDivElement>(null);
  const live = useMemo(() => liveEdges(p.graph, p.statuses), [p.graph, p.statuses]);
  const issueCount = useMemo(() => { const m = new Map<string, number>(); for (const i of p.issues) m.set(i.nodeId, (m.get(i.nodeId) ?? 0) + 1); return m; }, [p.issues]);

  const built: WfFlowNode[] = useMemo(() => p.graph.nodes.map((n) => ({
    id: n.id, type: "wf", position: mirror(p.rtl, n.position), selected: n.id === p.selected,
    data: { node: n, status: p.statuses.get(n.id) ?? "idle", bot: typeof n.config.botId === "string" ? p.bots[n.config.botId] ?? null : null, issues: issueCount.get(n.id) ?? 0, rtl: p.rtl },
    ariaLabel: n.label,
  })), [p.graph, p.selected, p.statuses, p.bots, issueCount, p.rtl]);
  // A controlled flow keeps what the canvas measured (sizes) and moves while dragging; the graph is the truth otherwise.
  const [nodes, setNodes] = useState<WfFlowNode[]>(built);
  useEffect(() => {
    setNodes((prev) => { const old = new Map(prev.map((n) => [n.id, n])); return built.map((n) => ({ ...n, measured: old.get(n.id)?.measured, width: old.get(n.id)?.width, height: old.get(n.id)?.height })); });
  }, [built]);

  const edges: Edge[] = useMemo(() => p.graph.edges.map((e) => {
    const src = p.graph.nodes.find((n) => n.id === e.source);
    const cases = Array.isArray(src?.config.cases) ? (src!.config.cases as string[]) : [];
    const label = e.sourceHandle && e.sourceHandle !== "out" ? (e.sourceHandle.startsWith("case_") ? cases[Number(e.sourceHandle.slice(5))] ?? e.sourceHandle : t(handleLabelKey(e.sourceHandle) as Key)) : undefined;
    const on = live.has(e.id);
    return { id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, label, animated: on, className: `wf-edge${on ? " is-live" : ""}${p.statuses.get(e.target) === "skipped" ? " is-skipped" : ""}`, ariaLabel: t("wf.edge.aria", { from: src?.label ?? e.source, to: p.graph.nodes.find((n) => n.id === e.target)?.label ?? e.target }) };
  }), [p.graph, live, p.statuses, t]);

  const onNodesChange = useCallback((changes: NodeChangeset<WfFlowNode>) => {
    setNodes((ns) => changes.applyTo(ns));
    let g = p.graph;
    for (const c of changes.toArray()) {
      if (c.type === "remove") g = removeNodes(g, [c.id]);
      else if (c.type === "select" && c.selected) p.onSelect(c.id);
    }
    if (g !== p.graph) p.onChange(g, true);
  }, [p]);
  const onNodeDragStop = useCallback((_e: unknown, node: WfFlowNode) => { p.onChange(moveNode(p.graph, node.id, mirror(p.rtl, node.position)), true); }, [p]);

  const onEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    let g = p.graph;
    for (const c of changes.toArray()) if (c.type === "remove") g = removeEdge(g, c.id);
    if (g !== p.graph) p.onChange(g, true);
  }, [p]);

  const onConnect = useCallback((c: Connection) => {
    const r = connect(p.graph, c.source, c.sourceHandle ?? undefined, c.target);
    if (r.error) p.onNotice(`wf.connect.${r.error}` as Key);
    else p.onChange(r.graph, true);
  }, [p]);

  const onDrop = (e: DragEvent) => {
    const type = e.dataTransfer.getData(DRAG_TYPE);
    if (!type) return;
    e.preventDefault();
    p.onDropType(type, mirror(p.rtl, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })));
  };

  const focusNode = (id: string | null) => {
    if (!id) return;
    p.onSelect(id);
    const el = wrap.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    el?.focus();
    const n = p.graph.nodes.find((x) => x.id === id);
    if (n) void flow.setCenter(mirror(p.rtl, n.position).x + NODE_W / 2, n.position.y + 40, { duration: 200, zoom: flow.getZoom() });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) p.onRedo(); else p.onUndo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); p.onRedo(); return; }
    const id = target.closest<HTMLElement>(".react-flow__node")?.dataset.id ?? p.selected;
    if (!id) return;
    const dirs: Record<string, "left" | "right" | "up" | "down"> = { ArrowLeft: p.rtl ? "right" : "left", ArrowRight: p.rtl ? "left" : "right", ArrowUp: "up", ArrowDown: "down" };
    const dir = dirs[e.key];
    if (dir && e.shiftKey) { e.preventDefault(); const step = 20; p.onChange(nudge(p.graph, id, dir === "left" ? -step : dir === "right" ? step : 0, dir === "up" ? -step : dir === "down" ? step : 0), true); return; }
    if (dir) { e.preventDefault(); focusNode(neighbour(p.graph, id, dir)); return; }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); p.onChange(removeNodes(p.graph, [id]), true); p.onSelect(null); return; }
    if (e.key === "Enter") { e.preventDefault(); p.onSelect(id); document.getElementById("wf-inspector-title")?.focus(); }
  };

  return (
    <div className="wf-canvas" ref={wrap} onKeyDown={onKeyDown} onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }} onDrop={onDrop}
      role="application" aria-label={t("wf.canvas.aria")} aria-describedby="wf-canvas-help">
      <p id="wf-canvas-help" className="sr-only">{t("wf.canvas.help")}</p>
      <ReactFlow<WfFlowNode, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onNodeDragStop={onNodeDragStop} onEdgesChange={onEdgesChange} onConnect={onConnect}
        onPaneClick={() => p.onSelect(null)} fitView fitViewOptions={{ padding: 0.25, maxZoom: 1 }} minZoom={0.2} maxZoom={1.6} nodesFocusable edgesFocusable
        deleteKeyCode={null} proOptions={{ hideAttribution: false }} ariaLabelConfig={{ "controls.ariaLabel": t("wf.canvas.controls"), "minimap.ariaLabel": t("wf.canvas.minimap") }}>
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} />
        <MiniMap pannable zoomable className="wf-minimap" nodeClassName={(n) => `wf-mini is-${(n.data as { node: { type: string } }).node.type.split(".")[0]}`} />
        <Controls className="wf-controls" showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export function WorkflowCanvas(p: CanvasProps) {
  return <ReactFlowProvider><Canvas {...p} /></ReactFlowProvider>;
}
