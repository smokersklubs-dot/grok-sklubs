/** Shared texts of the workflow studio: block kinds in the current language (keys in web/src/i18n, prefix `workflow.`). */
import type { t as T } from "../i18n";
import type { WorkflowNodeKind } from "../../../server/src/workflow-draft.js";

export const KIND_KEYS = {
  trigger: "workflow.kind.trigger", condition: "workflow.kind.condition", agent: "workflow.kind.agent",
  approval: "workflow.kind.approval", action: "workflow.kind.action", report: "workflow.kind.report",
} as const satisfies Record<WorkflowNodeKind, string>;

/** The kind names, for the canvas, the route preview and the palette. */
export function kindLabels(t: typeof T): Record<WorkflowNodeKind, string> {
  return Object.fromEntries(Object.entries(KIND_KEYS).map(([k, key]) => [k, t(key)])) as Record<WorkflowNodeKind, string>;
}
