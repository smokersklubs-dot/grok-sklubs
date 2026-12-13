import type { WorkflowRuntimeStatus } from "../../../server/src/workflow-runtime-status.js";

/** Only show native observations tied to the exact saved graph, never a previous selection. */
export function runtimeFor(value: unknown, workflowId: string, revision: number): WorkflowRuntimeStatus | null {
  if (!value || typeof value !== "object") return null;
  const r = value as WorkflowRuntimeStatus;
  if (r.workflowId !== workflowId || r.revision !== revision || !Number.isSafeInteger(revision) || revision < 1 ||
      !Number.isSafeInteger(r.observedAt) || r.observedAt < 0 ||
      !["unlinked", "unavailable", "plan-changed", "linked"].includes(r.state) ||
      !Array.isArray(r.nodes) || !Array.isArray(r.transfers)) return null;
  if (r.state === "linked" || r.state === "plan-changed") {
    if (typeof r.chantierId !== "string" || !r.chantierId || typeof r.chantierStatus !== "string" || !r.chantierStatus) return null;
  } else if (r.chantierId !== null || r.chantierStatus !== null) return null;
  if (r.state !== "linked" && (r.nodes.length || r.transfers.length)) return null;
  if (!r.nodes.every(n => n && typeof n.nodeId === "string" && !!n.nodeId &&
      ["waiting","running","checking","accepted","repairing","blocked","stopped","planned","unknown"].includes(n.state) &&
      Number.isSafeInteger(n.attempts) && n.attempts >= 0)) return null;
  if (!r.transfers.every(t => t && typeof t.edgeId === "string" && !!t.edgeId &&
      typeof t.receiptId === "string" && !!t.receiptId &&
      Number.isSafeInteger(t.attempt) && t.attempt > 0 &&
      Number.isSafeInteger(t.files) && t.files > 0 &&
      Number.isSafeInteger(t.bytes) && t.bytes >= 0 &&
      Number.isSafeInteger(t.verifiedAt) && t.verifiedAt >= 0 && t.verifiedAt <= r.observedAt)) return null;
  if (new Set(r.nodes.map(n => n.nodeId)).size !== r.nodes.length ||
      new Set(r.transfers.map(t => t.edgeId)).size !== r.transfers.length) return null;
  return r;
}

/** Preparing a chantier is not permission to execute it. */
export function preparedChantierId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const p = value as { chantierId?: unknown; executionAuthorized?: unknown };
  return p.executionAuthorized === false && typeof p.chantierId === "string" && p.chantierId.trim() ? p.chantierId : null;
}
