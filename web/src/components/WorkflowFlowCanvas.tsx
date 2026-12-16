import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow, Background, BackgroundVariant, Controls, MiniMap, Handle, Position, MarkerType,
  applyEdgeChanges, applyNodeChanges,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { BotAvatar } from "./Avatar";
import type { Bot } from "../types";
import type { WorkflowRuntimeStatus, WorkflowNodeStatus } from "../../../server/src/workflow-runtime-status.js";
import type { WorkflowDraft, WorkflowNodeKind, WorkflowPosition } from "../../../server/src/workflow-draft.js";

/** What the last real run (« Exécuter maintenant », schedule, web address, event) did with each block. */
export type RunMark = "ok" | "error" | "skipped" | "waiting" | "uncertain";
type StepData = { label: string; kind: WorkflowNodeKind; caption: string; detail: string; bot?: Bot; runtime?: WorkflowNodeStatus["state"]; run?: RunMark; http: boolean };
type StepNode = Node<StepData, "step">;

const GAP_X = 220, GAP_Y = 120;
const STATUS: Record<WorkflowNodeStatus["state"], string> = { waiting: "En attente", running: "En cours", checking: "Vérification", accepted: "Accepté", repairing: "Correction", blocked: "Bloqué", stopped: "Arrêté", planned: "À approuver", unknown: "Inconnu" };
const RUN: Record<RunMark, string> = { ok: "Réussi", error: "Échec", skipped: "Ignoré", waiting: "En attente", uncertain: "Incertain" };

function StepCard({ data, selected }: NodeProps<StepNode>) {
  return <div className="wf-rf-node" data-kind={data.kind} data-http={data.http || undefined} data-runtime={data.runtime} data-run={data.run} data-selected={selected || undefined}
    aria-label={`${data.caption} : ${data.label}${data.run ? " · " + RUN[data.run] : ""}${data.runtime ? " · " + STATUS[data.runtime] : ""}`}>
    {data.kind !== "trigger" && <Handle type="target" position={Position.Left} className="wf-rf-handle" aria-label="Entrée"/>}
    <span className="wf-rf-node-body">
      {data.bot && <span className="wf-canvas-avatar"><BotAvatar bot={data.bot} size={30} named/></span>}
      <span className="wf-rf-node-text">
        <small>{data.caption}</small>
        <strong>{data.label}</strong>
        {data.detail && <small className="wf-rf-detail">{data.detail}</small>}
      </span>
      {(data.run || data.runtime) && <span className="wf-rf-badge" data-state={data.run ?? data.runtime}>{data.run ? RUN[data.run] : STATUS[data.runtime!]}</span>}
    </span>
    <Handle type="source" position={Position.Right} className="wf-rf-handle" aria-label="Sortie"/>
  </div>;
}
const nodeTypes = { step: StepCard };

function caption(kind: WorkflowNodeKind, labels: Record<WorkflowNodeKind, string>, op: Record<string, unknown> | null): string {
  if (kind === "action" && op?.kind === "http") return "Appel à un service";
  if (kind === "action" && typeof op?.kind === "string") return "Traitement des données";
  return labels[kind];
}
function detail(node: WorkflowDraft["nodes"][number], bot: Bot | undefined): string {
  const op = node.config?.operation as Record<string, unknown> | undefined;
  if (node.kind === "action" && op?.kind === "http") {
    let host = "";
    const url = String(op.url ?? "").trim();
    if (url.startsWith("{{")) host = "adresse prise dans les données";
    else try { host = new URL(url.replace(/\{\{[^}]*\}\}/g, "x")).host; } catch { host = "adresse à compléter"; }
    return `${String(op.method ?? "GET")} · ${host}${Number(op.retries ?? 2) ? ` · ${Number(op.retries ?? 2)} reprise(s)` : ""}`;
  }
  if (node.kind === "action" && op?.kind) return String(op.kind);
  if (node.kind === "trigger") {
    const source = node.config?.source;
    return source === "schedule" ? "Programmé" : source === "webhook" ? "Adresse web" : source === "event" ? "Événement" : "Manuel ou programmé";
  }
  if (node.kind === "agent") return bot ? (bot.model || "Modèle par défaut") : node.agentId ? "Indisponible" : "Non attribué";
  return "";
}

type Props = {
  draft: WorkflowDraft; selected: string; disabled: boolean; labels: Record<WorkflowNodeKind, string>; agents: Bot[];
  runtime: WorkflowRuntimeStatus | null; marks: Record<string, RunMark> | null;
  onSelect: (id: string) => void; onMove: (id: string, position: WorkflowPosition) => void;
  onConnect: (source: string, target: string) => void; onRemoveEdges: (ids: string[]) => void; onRemoveNodes: (ids: string[]) => void;
};

/**
 * The workflow map, drawn with React Flow: drag blocks, link an output to an input with the mouse, select a link or a
 * block and press Suppr to remove it, zoom with the wheel or the controls, overview in the mini-map.
 * The draft stays the single source of truth: every change goes back to the studio, which keeps the undo history.
 */
export function WorkflowFlowCanvas({ draft, selected, disabled, labels, agents, runtime, marks, onSelect, onMove, onConnect, onRemoveEdges, onRemoveNodes }: Props) {
  const states = useMemo(() => new Map(runtime?.nodes.map((n) => [n.nodeId, n.state]) ?? []), [runtime]);
  const verified = useMemo(() => new Set(runtime?.transfers.map((t) => t.edgeId) ?? []), [runtime]);
  const built = useMemo<StepNode[]>(() => draft.nodes.map((n, i) => {
    const bot = n.agentId ? agents.find((b) => b.id === n.agentId) : undefined;
    const op = (n.config?.operation ?? null) as Record<string, unknown> | null;
    return {
      id: n.id, type: "step", selected: n.id === selected, deletable: n.kind !== "trigger" && !disabled, draggable: !disabled,
      position: n.position ?? { x: 24 + (i % 3) * GAP_X, y: 24 + Math.floor(i / 3) * GAP_Y },
      data: { label: n.label, kind: n.kind, caption: caption(n.kind, labels, op), detail: detail(n, bot), bot, runtime: states.get(n.id), run: marks?.[n.id], http: op?.kind === "http" },
    };
  }), [draft, selected, disabled, labels, agents, states, marks]);
  const builtEdges = useMemo<Edge[]>(() => draft.edges.map((e) => {
    const from = draft.nodes.find((n) => n.id === e.source);
    const b = from?.kind === "condition" ? from.config?.branches as Record<string, unknown> | undefined : undefined;
    const cases = from?.kind === "condition" && Array.isArray(from.config?.cases) ? from.config!.cases as Record<string, unknown>[] : null;
    const caseIdx = cases ? cases.findIndex((c) => c.target === e.target) : -1;
    const branch = b?.yes === e.target ? "VRAI" : b?.no === e.target ? "FAUX" : caseIdx >= 0 ? "CAS " + (caseIdx + 1) : cases && from?.config?.default === e.target ? "SINON" : undefined;
    const ran = marks ? marks[e.source] === "ok" && (marks[e.target] === "ok" || marks[e.target] === "error") : false;
    return {
      id: e.id, source: e.source, target: e.target, label: branch, deletable: !disabled,
      className: [verified.has(e.id) ? "is-verified" : "", ran ? "is-ran" : "", branch ? "is-" + branch.toLowerCase() : ""].filter(Boolean).join(" ") || undefined,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    };
  }), [draft, disabled, verified, marks]);
  // React Flow owns the transient state (dragging, selection); the draft is re-read whenever it changes.
  const [nodes, setNodes] = useState<StepNode[]>(built);
  const [edges, setEdges] = useState<Edge[]>(builtEdges);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!wide) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setWide(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [wide]);
  useEffect(() => setNodes(built), [built]);
  useEffect(() => setEdges(builtEdges), [builtEdges]);

  const valid = (c: Connection | Edge) => {
    if (!c.source || !c.target || c.source === c.target) return false;
    const target = draft.nodes.find((n) => n.id === c.target);
    return !!target && target.kind !== "trigger" && !draft.edges.some((e) => e.source === c.source && e.target === c.target);
  };
  return <section className="wf-canvas-section" aria-label="Carte du workflow">
    <div className="wf-panel-head"><h3>Carte des étapes</h3><button type="button" className="btn btn-small" aria-pressed={wide} onClick={() => setWide((v) => !v)}>{wide ? "Réduire (Échap)" : "Plein écran"}</button></div>
    <p>Relie la sortie d’un bloc (point de droite) à l’entrée d’un autre (point de gauche). Sélectionne un lien ou un bloc puis appuie sur Suppr pour le retirer. Ctrl+Z annule, Ctrl+Maj+Z rétablit. Molette ou boutons pour zoomer.</p>
    <div className="wf-rf" data-disabled={disabled || undefined} data-wide={wide || undefined}>
      {wide && <button type="button" className="btn btn-small wf-rf-close" onClick={() => setWide(false)}>Réduire (Échap)</button>}
      <ReactFlow<StepNode, Edge> key={wide ? "wide" : "inline"}
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodesChange={(changes: NodeChange<StepNode>[]) => setNodes((prev) => applyNodeChanges(changes.filter((c) => c.type !== "remove"), prev))}
        onEdgesChange={(changes: EdgeChange<Edge>[]) => setEdges((prev) => applyEdgeChanges(changes.filter((c) => c.type !== "remove"), prev))}
        onNodeDragStop={(_e, node) => { const p = { x: Math.max(0, Math.min(4000, Math.round(node.position.x))), y: Math.max(0, Math.min(4000, Math.round(node.position.y))) }; onMove(node.id, p); }}
        onNodeClick={(_e, node) => onSelect(node.id)}
        onConnect={(c) => { if (!disabled && valid(c)) onConnect(c.source, c.target); }}
        isValidConnection={valid}
        onEdgesDelete={(list) => { if (!disabled && list.length) onRemoveEdges(list.map((e) => e.id)); }}
        onNodesDelete={(list) => { const ids = list.filter((n) => n.data.kind !== "trigger").map((n) => n.id); if (!disabled && ids.length) onRemoveNodes(ids); }}
        nodesDraggable={!disabled} nodesConnectable={!disabled} elementsSelectable
        deleteKeyCode={disabled ? null : ["Delete", "Backspace"]}
        translateExtent={[[-400, -400], [4600, 4600]]} nodeExtent={[[0, 0], [4000, 4000]]}
        minZoom={0.3} maxZoom={1.8} fitView fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{ "node.a11yDescription.default": "Appuie sur Entrée ou Espace pour sélectionner un bloc, puis sur les flèches pour le déplacer. Suppr le retire.", "edge.a11yDescription.default": "Appuie sur Entrée ou Espace pour sélectionner ce lien. Suppr le retire." }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.2}/>
        <Controls showInteractive={false} aria-label="Zoom de la carte"/>
        <MiniMap pannable zoomable ariaLabel="Vue d’ensemble" nodeStrokeWidth={2} className="wf-rf-minimap" style={{ width: 150, height: 100 }}/>
      </ReactFlow>
    </div>
    {!!runtime?.transfers.length && <ul className="wf-transfer-list" aria-label="Copies vérifiées">{runtime.transfers.map((t) => {
      const edge = draft.edges.find((e) => e.id === t.edgeId);
      const label = (id: string | undefined) => draft.nodes.find((n) => n.id === id)?.label ?? "Étape";
      return <li key={t.receiptId}>{label(edge?.source)} → {label(edge?.target)} : {t.files} fichier(s), {t.bytes} octets · tentative {t.attempt} · {new Date(t.verifiedAt).toLocaleTimeString()}</li>;
    })}</ul>}
  </section>;
}
