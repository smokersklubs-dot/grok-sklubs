/**
 * One node on the Workflow Studio canvas: its 3D category icon (or, for an agent / creation node, the chosen
 * companion's animated mascot, whose mood follows the live run), its label and type, its readiness and live status,
 * and its connection points (one per output: a condition has « oui » / « non », a loop « chaque » / « fin »).
 */
import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { handlesOf, isExternal, isTriggerType, nodeDef } from "../../../../server/src/clientshared/workflownodes.ts";
import { useT, type Key } from "../../i18n";
import { Character, type CharacterState } from "../Character";
import type { Bot } from "../../types";
import type { EditorNode, NodeRunStatus } from "./graph";
import { CATEGORY_ICON, Icon3D } from "./WfIcon";

export type WfNodeData = { node: EditorNode; status: NodeRunStatus; bot: Bot | null; issues: number; rtl: boolean };
export type WfFlowNode = Node<WfNodeData, "wf">;

const MOOD: Record<NodeRunStatus, CharacterState> = { idle: "idle", queued: "idle", running: "working", waiting: "waiting", done: "happy", failed: "idle", skipped: "sleeping" };
export const handleLabelKey = (h: string): string => (h.startsWith("case_") ? "wf.handle.case" : `wf.handle.${h}`);

function NodeCard({ data, selected }: NodeProps<WfFlowNode>) {
  const t = useT();
  const { node, status, bot, issues, rtl } = data;
  const def = nodeDef(node.type);
  const handles = handlesOf(node.type, node.config);
  const external = isExternal(node.type, node.config) || node.type === "human.approval";
  const typeLabel = t(`wf.node.${node.type}.label` as Key);
  const statusText = status === "idle" ? "" : t(`wf.status.${status}` as Key);
  const cases = Array.isArray(node.config.cases) ? (node.config.cases as string[]) : [];
  return (
    <div className={`wf-node is-${def?.category ?? "logic"} is-${status}${selected ? " is-selected" : ""}`} data-node-id={node.id}
      aria-label={[node.label, typeLabel, statusText, issues ? t("wf.node.toComplete") : ""].filter(Boolean).join(", ")}>
      {!isTriggerType(node.type) && <Handle type="target" position={rtl ? Position.Right : Position.Left} className="wf-handle is-in" aria-label={t("wf.handle.in")} />}
      <div className="wf-node-art">
        {def?.mascot && bot ? <Character bot={bot} size={44} state={MOOD[status]} label={null} /> : <Icon3D name={CATEGORY_ICON[def?.category ?? "logic"]} size={40} />}
      </div>
      <div className="wf-node-text">
        <span className="wf-node-type">{typeLabel}{bot && def?.mascot ? ` · ${bot.name}` : ""}</span>
        <strong className="wf-node-label">{node.label}</strong>
        <span className="wf-node-meta">
          {external && <span className="wf-pill is-rose">{t("wf.node.approvalBound")}</span>}
          {issues > 0 && <span className="wf-pill is-amber">{t("wf.node.toComplete")}</span>}
          {statusText && <span className={`wf-pill is-status is-${status}`}>{statusText}</span>}
        </span>
      </div>
      <div className="wf-node-outs">
        {handles.map((h, i) => (
          <div key={h} className="wf-out" style={{ top: `${((i + 1) / (handles.length + 1)) * 100}%` }}>
            {handles.length > 1 && <span className="wf-out-label">{h.startsWith("case_") ? cases[Number(h.slice(5))] ?? h : t(handleLabelKey(h) as Key)}</span>}
            <Handle type="source" id={h} position={rtl ? Position.Left : Position.Right} className={`wf-handle is-out is-${h.replace(/_\d+$/, "")}`}
              aria-label={t("wf.handle.out", { name: h.startsWith("case_") ? cases[Number(h.slice(5))] ?? h : t(handleLabelKey(h) as Key) })} style={{ top: "50%" }} />
          </div>
        ))}
      </div>
    </div>
  );
}
export const WorkflowNodeCard = memo(NodeCard);
