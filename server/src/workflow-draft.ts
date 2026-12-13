/**
 * WF01 — declarative workflow draft validation (PR #128), now backed by the typed graph of WF02 (workflow-graph.ts):
 * typed nodes from the shared registry, named outputs, positions and bounded loops. A draft is still never run or
 * activated by saving it: execution is workflow-engine.ts, activation an explicit owner action (workflow-service.ts).
 * PR #128 drafts (six kinds, no type) stay valid: each kind maps to one registry type.
 */
export { WORKFLOW_NODE_KINDS, validateWorkflowGraph as validateWorkflowDraft } from "./workflow-graph.js";
export type { WorkflowNodeKind, WorkflowNode, WorkflowEdge, WorkflowDraft, WorkflowValidation, WorkflowIssue } from "./workflow-graph.js";
import type { WorkflowDraft } from "./workflow-graph.js";

/** The owner is supplied by the authenticated server session, never trusted from an agent draft. */
export function assertWorkflowOwner(draft: WorkflowDraft, authenticatedUserId: string): void {
  if (!authenticatedUserId || draft.ownerId !== authenticatedUserId) throw new Error("Workflow does not belong to this account.");
}
