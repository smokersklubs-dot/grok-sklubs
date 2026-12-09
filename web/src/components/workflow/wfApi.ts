/** Workflow Studio — the server routes it uses (server/src/workflow-draft-routes.ts, workflow-run-routes.ts) and their shapes. */
import { api } from "../../api";
import type { DraftLike } from "./graph";

export interface StoredDraft { draft: DraftLike; revision: number; createdAt: number; updatedAt: number }
export interface Activation { workflowId: string; revision: number; triggerType: string; activatedAt: number; webhookPath: string | null; nextAt: number | null }
export type RunStatus = "queued" | "running" | "waiting_approval" | "paused" | "retrying" | "completed" | "failed" | "cancelled";
export interface StepView { key: string; nodeId: string; status: string; attempt: number; input: unknown; output: unknown; logs: string[]; error: string; costUsd: number; startedAt: number | null; finishedAt: number | null; durationMs: number | null }
export interface ApprovalView { id: string; runId: string; workflowId: string; nodeId: string; stepKey: string; payloadHash: string; summary: { type?: string; label?: string; external?: boolean; input?: unknown }; status: string; createdAt: number; decidedAt: number | null }
export interface RunView { id: string; workflowId: string; revision: number; name: string; status: RunStatus; triggerType: string; error: string; costUsd: number; createdAt: number; startedAt: number | null; finishedAt: number | null; durationMs: number | null; report: unknown; steps?: StepView[]; approvals?: ApprovalView[] }
export interface Overview { stats: { active: number; runsToday: number; pendingApprovals: number; failuresToday: number; running: number }; activations: Activation[]; approvals: ApprovalView[] }
export interface AppTool { connectorId: string; connectorName: string; tool: string; readOnly: boolean }

const enc = encodeURIComponent;
export const wfApi = {
  list: () => api<{ drafts: StoredDraft[] }>("GET", "/workflow-drafts"),
  get: (id: string) => api<{ item: StoredDraft }>("GET", `/workflow-drafts/${enc(id)}`),
  create: (draft: DraftLike) => api<{ item: StoredDraft }>("POST", "/workflow-drafts", draft),
  save: (id: string, draft: DraftLike, expectedRevision: number) => api<{ item: StoredDraft; revoked: number }>("PUT", `/workflow-drafts/${enc(id)}`, { draft, expectedRevision }),
  remove: (id: string, revision: number) => api("DELETE", `/workflow-drafts/${enc(id)}?revision=${revision}`),
  history: (id: string) => api<{ history: { revision: number; savedAt: number; draft: DraftLike }[] }>("GET", `/workflow-drafts/${enc(id)}/history`),
  fromTemplate: (templateId: string, botId?: string) => api<{ item: StoredDraft }>("POST", "/workflow-drafts/from-template", { templateId, botId }),
  compose: (request: string, botId?: string) => api<{ item: StoredDraft; source: "model" | "template"; templateId: string | null; note: string }>("POST", "/workflow-compose", { request, botId }),
  run: (id: string, payload: unknown) => api<{ run: RunView }>("POST", `/workflow-drafts/${enc(id)}/run`, { payload }),
  activate: (id: string) => api<{ activation: Activation }>("POST", `/workflow-drafts/${enc(id)}/activate`),
  activation: (id: string) => api<{ activation: Activation | null }>("GET", `/workflow-drafts/${enc(id)}/activation`),
  deactivate: (id: string) => api<{ deactivated: boolean }>("DELETE", `/workflow-drafts/${enc(id)}/activate`),
  overview: () => api<Overview>("GET", "/workflow-studio/overview"),
  apps: () => api<{ tools: AppTool[] }>("GET", "/workflow-studio/apps"),
  runs: (workflowId?: string) => api<{ runs: RunView[] }>("GET", `/workflow-runs${workflowId ? `?workflowId=${enc(workflowId)}` : ""}`),
  getRun: (id: string) => api<{ run: RunView }>("GET", `/workflow-runs/${enc(id)}`),
  runAction: (id: string, action: "cancel" | "pause" | "resume") => api<{ run: RunView }>("POST", `/workflow-runs/${enc(id)}/${action}`),
  decide: (id: string, approve: boolean, payloadHash: string) => api("POST", `/workflow-approvals/${enc(id)}`, { approve, payloadHash }),
};
