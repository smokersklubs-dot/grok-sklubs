import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow, Background, BackgroundVariant, MiniMap, Handle, Position, MarkerType, Panel, useReactFlow, useViewport,
  applyEdgeChanges, applyNodeChanges,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { workspaceText } from "../lib/workflowCanvasText";
import { WorkflowNodePalette, type PaletteKind } from "./WorkflowNodePalette";
import { Icon, type IconName } from "./Icon";
import { BotAvatar } from "./Avatar";
import type { Bot } from "../types";
import { intlLocale, useLocale, useT, type t as T } from "../i18n";
import type { WorkflowRuntimeStatus, WorkflowNodeStatus } from "../../../server/src/workflow-runtime-status.js";
import type { WorkflowDraft, WorkflowNodeKind, WorkflowPosition } from "../../../server/src/workflow-draft.js";

/** What the last real run (« Exécuter maintenant », schedule, web address, event) did with each block. */
export type RunMark = "ok" | "error" | "skipped" | "waiting" | "uncertain";
type StepData = { label: string; kind: WorkflowNodeKind; caption: string; detail: string; icon:IconName; tone:string; bot?: Bot; runtime?: WorkflowNodeStatus["state"]; run?: RunMark; http: boolean; runText?: string; runtimeText?: string };
type StepNode = Node<StepData, "step">;

const GAP_X = 220, GAP_Y = 120;
const STATUS = { waiting: "workflow.status.waiting", running: "workflow.status.running", checking: "workflow.canvas.checking", accepted: "workflow.canvas.accepted", repairing: "workflow.canvas.repairing", blocked: "workflow.canvas.blocked", stopped: "workflow.canvas.stopped", planned: "workflow.canvas.planned", unknown: "workflow.canvas.unknown" } as const satisfies Record<WorkflowNodeStatus["state"], string>;
const RUN = { ok: "workflow.status.ok", error: "workflow.status.error", skipped: "workflow.status.skipped", waiting: "workflow.status.waiting", uncertain: "workflow.status.uncertain" } as const satisfies Record<RunMark, string>;

function StepCard({ data, selected }: NodeProps<StepNode>) {
  const t = useT();
  return <div className="wf-rf-node" data-kind={data.kind} data-tone={data.tone} data-http={data.http || undefined} data-runtime={data.runtime} data-run={data.run} data-selected={selected || undefined}
    aria-label={`${data.caption} : ${data.label}${data.runText ? " · " + data.runText : ""}${data.runtimeText ? " · " + data.runtimeText : ""}`}>
    {data.kind !== "trigger" && <Handle type="target" position={Position.Left} className="wf-rf-handle" aria-label={t("workflow.canvas.input")}/>}
    <span className="wf-rf-node-body">
      {data.bot ? <span className="wf-canvas-avatar"><BotAvatar bot={data.bot} size={30} named/></span> : <span className="wf-node-icon"><Icon name={data.icon} size={19}/></span>}
      <span className="wf-rf-node-text">
        <small>{data.caption}</small>
        <strong>{data.label}</strong>
        {data.detail && <small className="wf-rf-detail">{data.detail}</small>}
      </span>
      {(data.run || data.runtime) && <span className="wf-rf-badge" data-state={data.run ?? data.runtime}>{data.run ? data.runText : data.runtimeText}</span>}
    </span>
    <Handle type="source" position={Position.Right} className="wf-rf-handle" aria-label={t("workflow.canvas.output")}/>
  </div>;
}
const nodeTypes = { step: StepCard };
function ZoomDock({ map, onMap, onArrange, disabled }: { map:boolean;onMap:()=>void;onArrange:()=>void;disabled:boolean }) {
  const t=useT(), l=workspaceText(useLocale()), {zoom}=useViewport(), flow=useReactFlow();
  return <div className="wf-zoom-dock nodrag nopan" role="toolbar" aria-label={t("workflow.canvas.zoom")}>
    <button type="button" title={t("cvx.zoomOut")} aria-label={t("cvx.zoomOut")} onClick={()=>void flow.zoomOut()}><Icon name="zoomOut" size={17}/></button>
    <span aria-live="off">{Math.round(zoom*100)} %</span>
    <button type="button" title={t("cvx.zoomIn")} aria-label={t("cvx.zoomIn")} onClick={()=>void flow.zoomIn()}><Icon name="zoomIn" size={17}/></button>
    <button type="button" title={t("cvx.fit")} aria-label={t("cvx.fit")} onClick={()=>void flow.fitView({padding:.2,maxZoom:1})}><Icon name="fit" size={17}/></button>
    <button type="button" title={l.arrange} aria-label={l.arrange} disabled={disabled} onClick={()=>{onArrange();requestAnimationFrame(()=>void flow.fitView({padding:.2,maxZoom:1}));}}><Icon name="tidy" size={17}/></button>
    <button type="button" aria-pressed={map} title={t("workflow.canvas.overview")} aria-label={t("workflow.canvas.overview")} onClick={onMap}><Icon name="layers" size={17}/></button>
  </div>;
}

export function caption(kind: WorkflowNodeKind, labels: Record<WorkflowNodeKind, string>, op: Record<string, unknown> | null, t: typeof T): string {
  if (kind === "action" && op?.kind === "http") return t("workflow.block.http");
  if (kind === "action" && op?.kind === "file_import") return t("workflow.files.title");
  if (kind === "action" && op?.kind === "subworkflow") return t("workflow.block.sub");
  if (kind === "action" && op?.kind === "artifact_record") return t("workflow.artifactRecord.title");
  if (kind === "action" && op?.kind === "connector_read") return t("workflow.block.readNoWrite");
  if (kind === "action" && op?.kind === "format" && op.mode==="text") return t("workflow.data.textTemplate");
  if (kind === "action" && typeof op?.kind === "string") return t("workflow.block.data");
  return labels[kind];
}
export function nodeTone(kind:WorkflowNodeKind, op:Record<string,unknown>|null):string {
  if(kind==="trigger"||kind==="approval"||op?.kind==="file_import"||op?.kind==="artifact_record")return "orange";
  if(kind==="agent")return "green";
  if(kind==="condition"||op?.kind==="subworkflow")return "purple";
  return "blue";
}
export function nodeIcon(kind: WorkflowNodeKind, op: Record<string,unknown>|null):IconName {
  if(kind==="trigger")return "bolt";
  if(kind==="agent")return "brain";
  if(kind==="condition")return "hook";
  if(kind==="approval")return "shield";
  if(kind==="report")return "send";
  if(op?.kind==="file_import")return "file";
  if(op?.kind==="http")return "globe";
  if(op?.kind==="format"&&op.mode==="text")return "chat";
  if(op?.kind==="artifact_record")return "folder";
  return "layers";
}
function detail(node: WorkflowDraft["nodes"][number], bot: Bot | undefined, t: typeof T): string {
  const op = node.config?.operation as Record<string, unknown> | undefined;
  if (node.kind === "action" && op?.kind === "http") {
    let host = "";
    const url = String(op.url ?? "").trim();
    if (url.startsWith("{{")) host = t("workflow.canvas.urlFromData");
    else try { host = new URL(url.replace(/\{\{[^}]*\}\}/g, "x")).host; } catch { host = t("workflow.canvas.urlMissing"); }
    return `${String(op.method ?? "GET")} · ${host}${Number(op.retries ?? 2) ? " · " + t("workflow.canvas.retries", { n: Number(op.retries ?? 2) }) : ""}`;
  }
  if (node.kind === "action" && op?.kind) return "";
  if (node.kind === "trigger") {
    const source = node.config?.source;
    return t(source === "schedule" ? "workflow.source.schedule" : source === "webhook" ? "workflow.source.webhook" : source === "event" ? "workflow.source.event" : "workflow.canvas.manualOrScheduled");
  }
  if (node.kind === "agent") return bot ? (bot.model || t("workflow.canvas.defaultModel")) : node.agentId ? t("workflow.canvas.unavailable") : t("workflow.common.unassigned");
  return "";
}

type Props = {
  draft: WorkflowDraft; selected: string; disabled: boolean; labels: Record<WorkflowNodeKind, string>; agents: Bot[];
  runtime: WorkflowRuntimeStatus | null; marks: Record<string, RunMark> | null;
  onArrange:()=>void; onAdd: (kind: PaletteKind) => void; inspectorOpen: boolean; onInspector: () => void;
  onSelect: (id: string) => void; onMove: (id: string, position: WorkflowPosition) => void;
  onConnect: (source: string, target: string) => void; onRemoveEdges: (ids: string[]) => void; onRemoveNodes: (ids: string[]) => void;
};

/**
 * The workflow map, drawn with React Flow: drag blocks, link an output to an input with the mouse, select a link or a
 * block and press Suppr to remove it, zoom with the wheel or the controls, overview in the mini-map.
 * The draft stays the single source of truth: every change goes back to the studio, which keeps the undo history.
 */
export function WorkflowFlowCanvas({ draft, selected, disabled, labels, agents, runtime, marks, onArrange, onAdd, inspectorOpen, onInspector, onSelect, onMove, onConnect, onRemoveEdges, onRemoveNodes }: Props) {
  const t = useT();
  const states = useMemo(() => new Map(runtime?.nodes.map((n) => [n.nodeId, n.state]) ?? []), [runtime]);
  const verified = useMemo(() => new Set(runtime?.transfers.map((t) => t.edgeId) ?? []), [runtime]);
  const built = useMemo<StepNode[]>(() => draft.nodes.map((n, i) => {
    const bot = n.agentId ? agents.find((b) => b.id === n.agentId) : undefined;
    const op = (n.config?.operation ?? null) as Record<string, unknown> | null;
    return {
      id: n.id, type: "step", selected: n.id === selected, deletable: n.kind !== "trigger" && !disabled, draggable: !disabled,
      position: n.position ?? { x: 24 + (i % 3) * GAP_X, y: 24 + Math.floor(i / 3) * GAP_Y },
      data: { label: n.label, kind: n.kind, caption: caption(n.kind, labels, op, t), detail: detail(n, bot, t), icon:nodeIcon(n.kind,op), tone:nodeTone(n.kind,op), bot, runtime: states.get(n.id), run: marks?.[n.id], http: op?.kind === "http",
        runText: marks?.[n.id] ? t(RUN[marks[n.id]!]) : undefined, runtimeText: states.get(n.id) ? t(STATUS[states.get(n.id)!]) : undefined },
    };
  }), [draft, selected, disabled, labels, agents, states, marks, t]);
  const builtEdges = useMemo<Edge[]>(() => draft.edges.map((e) => {
    const from = draft.nodes.find((n) => n.id === e.source);
    const b = from?.kind === "condition" ? from.config?.branches as Record<string, unknown> | undefined : undefined;
    const cases = from?.kind === "condition" && Array.isArray(from.config?.cases) ? from.config!.cases as Record<string, unknown>[] : null;
    const caseIdx = cases ? cases.findIndex((c) => c.target === e.target) : -1;
    // `branch` keeps a fixed id for the CSS class (is-vrai, is-faux, is-cas, is-sinon); `label` is what the map shows.
    const branch = b?.yes === e.target ? "vrai" : b?.no === e.target ? "faux" : caseIdx >= 0 ? "cas" : cases && from?.config?.default === e.target ? "sinon" : undefined;
    const label = branch === "vrai" ? t("workflow.canvas.true") : branch === "faux" ? t("workflow.canvas.false") : branch === "cas" ? t("workflow.canvas.case", { n: caseIdx + 1 }) : branch === "sinon" ? t("workflow.canvas.otherwise") : undefined;
    const ran = marks ? marks[e.source] === "ok" && (marks[e.target] === "ok" || marks[e.target] === "error") : false;
    return {
      id: e.id, source: e.source, target: e.target, label, deletable: !disabled,
      className: [verified.has(e.id) ? "is-verified" : "", ran ? "is-ran" : "", branch ? "is-" + branch : ""].filter(Boolean).join(" ") || undefined,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    };
  }), [draft, disabled, verified, marks, t]);
  // React Flow owns the transient state (dragging, selection); the draft is re-read whenever it changes.
  const [nodes, setNodes] = useState<StepNode[]>(built);
  const [edges, setEdges] = useState<Edge[]>(builtEdges);
  const [wide, setWide] = useState(false);
  const [pan, setPan] = useState(false);
  const [map,setMap]=useState(false);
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
  return <section className="wf-canvas-section" aria-label={t("workflow.canvas.aria")}>
    <div className="wf-panel-head"><h3>{t("workflow.canvas.title")}</h3><button type="button" className="btn btn-small" aria-pressed={wide} onClick={() => setWide((v) => !v)}>{wide ? t("workflow.canvas.shrink") : t("workflow.canvas.fullscreen")}</button></div>
    <p className="wf-canvas-help">{t("workflow.canvas.help")}</p>
    <div className="wf-rf" data-disabled={disabled || undefined} data-wide={wide || undefined}>
      {wide && <button type="button" className="btn btn-small wf-rf-close" onClick={() => setWide(false)}>{t("workflow.canvas.shrink")}</button>}
      <ReactFlow<StepNode, Edge> key={wide ? "wide" : "inline"}
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodesChange={(changes: NodeChange<StepNode>[]) => setNodes((prev) => applyNodeChanges(changes.filter((c) => c.type !== "remove"), prev))}
        onEdgesChange={(changes: EdgeChange<Edge>[]) => setEdges((prev) => applyEdgeChanges(changes.filter((c) => c.type !== "remove"), prev))}
        onNodeDragStop={(_e, node) => { const p = { x: Math.max(0, Math.min(4000, Math.round(node.position.x))), y: Math.max(0, Math.min(4000, Math.round(node.position.y))) }; onMove(node.id, p); }}
        onNodeClick={(_e, node) => {if(!pan){setWide(false);onSelect(node.id);}}}
        onConnect={(c) => { if (!disabled && valid(c)) onConnect(c.source, c.target); }}
        isValidConnection={valid}
        onEdgesDelete={(list) => { if (!disabled && list.length) onRemoveEdges(list.map((e) => e.id)); }}
        onNodesDelete={(list) => { const ids = list.filter((n) => n.data.kind !== "trigger").map((n) => n.id); if (!disabled && ids.length) onRemoveNodes(ids); }}
        nodesDraggable={!disabled && !pan} nodesConnectable={!disabled && !pan} elementsSelectable={!pan}
        panOnDrag={pan ? true : [1,2]} selectionOnDrag={!pan}
        deleteKeyCode={disabled ? null : ["Delete", "Backspace"]}
        translateExtent={[[-400, -400], [4600, 4600]]} nodeExtent={[[0, 0], [4000, 4000]]}
        minZoom={0.3} maxZoom={1.8} fitView fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{ "node.a11yDescription.default": t("workflow.canvas.nodeA11y"), "edge.a11yDescription.default": t("workflow.canvas.edgeA11y") }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.2}/>
        <Panel position="bottom-center"><WorkflowNodePalette disabled={disabled || draft.nodes.length>=100 || draft.edges.length>=300} add={kind=>{setWide(false);onAdd(kind);}} inspectorOpen={inspectorOpen} onInspector={()=>{setWide(false);onInspector();}} pan={pan} onPan={setPan} findNodes={built.map(n=>({id:n.id,label:n.data.label,caption:n.data.caption,icon:n.data.icon,tone:n.data.tone}))} onFind={id=>{setPan(false);onSelect(id);}}/></Panel>
        <Panel position="bottom-left"><ZoomDock map={map} onMap={()=>setMap(v=>!v)} disabled={disabled} onArrange={onArrange}/></Panel>
        {map&&<MiniMap pannable zoomable ariaLabel={t("workflow.canvas.overview")} nodeStrokeWidth={2} className="wf-rf-minimap" style={{ width: 150, height: 100 }}/> }
      </ReactFlow>
    </div>
    {!!runtime?.transfers.length && <ul className="wf-transfer-list" aria-label={t("workflow.canvas.transfers")}>{runtime.transfers.map((tr) => {
      const edge = draft.edges.find((e) => e.id === tr.edgeId);
      const label = (id: string | undefined) => draft.nodes.find((n) => n.id === id)?.label ?? t("workflow.canvas.step");
      return <li key={tr.receiptId}>{label(edge?.source)} → {label(edge?.target)} : {t("workflow.canvas.transfer", { files: tr.files, bytes: tr.bytes })} · {t("workflow.common.attempt", { n: tr.attempt })} · {new Date(tr.verifiedAt).toLocaleTimeString(intlLocale())}</li>;
    })}</ul>}
  </section>;
}
