/**
 * WF01.3 — safe, deterministic workflow preview.
 * Deliberately has NO connector, model, scheduler, shell, HTTP, browser or file side effects.
 * A preview cannot approve, queue, run or publish a workflow.
 */
import { createHash } from "node:crypto";
import { parseJoinOperation } from "./workflow-data.js";
import { assertWorkflowOwner, validateWorkflowDraft, type WorkflowDraft, type WorkflowNodeKind } from "./workflow-draft.js";

export type PreviewStep = {
  nodeId: string;
  kind: WorkflowNodeKind;
  label: string;
  dependsOn: string[];
  /** Earliest structural wave; not a claim that execution is permitted. */
  wave: number;
  requiresOwnerApproval: boolean;
  advisory: string;
  state: "planned";
};
export type WorkflowPreview = {
  workflowId: string;
  ownerId: string;
  fingerprint: string;
  createdAt: number;
  mode: "dry-run";
  executable: false;
  approvalNodes: string[];
  steps: PreviewStep[];
  waves: string[][];
};

const ADVISORY: Record<WorkflowNodeKind, string> = {
  trigger: "Trigger evaluated hypothetically; no schedule or event subscribed.",
  condition: "Branch logic not evaluated; all paths are shown, never executed.",
  agent: "Agent call not made; tokens, tools, quotas and costs remain unchanged.",
  approval: "Owner approval not requested; every real run needs a fresh, scoped decision.",
  action: "External action forbidden in preview; explicit owner approval required in a future real run.",
  report: "Example trace only; no result, report, or artifact written.",
};

/** Only an authenticated caller-supplied owner may inspect their own graph. */
export function planWorkflowDraft(draft: WorkflowDraft, ownerId: string, createdAt = Date.now()): WorkflowPreview {
  assertWorkflowOwner(draft, ownerId);
  const validation = validateWorkflowDraft(draft);
  if (!validation.ok) throw new Error(validation.errors.join("; "));
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw new Error("Invalid preview timestamp.");

  // JSON clone erases arbitrary prototypes and prevents subsequent mutations to the draft changing the trace.
  const snapshot = JSON.parse(JSON.stringify(draft)) as WorkflowDraft;
  const byId = new Map(snapshot.nodes.map(n => [n.id, n]));
  const parents = new Map(snapshot.nodes.map(n => [n.id, [] as string[]]));
  for (const edge of snapshot.edges) parents.get(edge.target)!.push(edge.source);
  const waveOf = new Map<string, number>();
  const waves: string[][] = [];
  const steps = validation.order.map(id => {
    const node = byId.get(id)!;
    const dependsOn = [...new Set(parents.get(id)!)].sort();
    const op = node.kind === "action" ? node.config?.operation as Record<string,unknown> | undefined : undefined;
    if (op?.kind === "join") parseJoinOperation(op, parents.get(id)!);
    const wave = dependsOn.length ? 1 + Math.max(...dependsOn.map(parent => waveOf.get(parent)!)) : 0;
    waveOf.set(id, wave);
    (waves[wave] ??= []).push(id);
    return {
      nodeId: id,
      kind: node.kind,
      label: node.label,
      dependsOn,
      wave,
      requiresOwnerApproval: node.kind === "approval" || node.kind === "action",
      advisory: ADVISORY[node.kind],
      state: "planned" as const,
    };
  });
  const fingerprint = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return {
    workflowId: snapshot.id, ownerId, fingerprint, createdAt,
    mode: "dry-run", executable: false,
    approvalNodes: steps.filter(s => s.requiresOwnerApproval).map(s => s.nodeId),
    steps,
    waves,
  };
}
