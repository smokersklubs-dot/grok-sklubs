/**
 * WF02 — activation and triggers. Draft ≠ active: `activate` is the owner's explicit action; it pins the exact saved
 * revision (a copy of its graph) that triggers will run, until the owner activates a newer one or deactivates. Editing
 * the draft never changes what runs, and revokes the approvals pending for it (workflow-engine.ts revokeForWorkflow).
 *
 * Trigger adapters (existing modules, no rewrite): schedule → cron.ts (same parser as routines), e-mail received →
 * the companion's own mailbox (inbound_mail, botmail.ts), new file → the companion's library folder (folderSnapshot,
 * routinefolderwatch.ts), app event → internal events (internalevents.ts), webhook → an unguessable per-activation URL,
 * manual → « Exécuter ». Each start carries an idempotency key (the schedule slot, the mail id, the event, the delivery),
 * so the same occurrence never makes two runs.
 */
import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isTriggerType } from "./clientshared/workflownodes.js";
import { isValidTimezone, nextRun, parseCron } from "./cron.js";
import { typeOf, validateWorkflowGraph, type WorkflowDraft } from "./workflow-graph.js";
import { WorkflowRunError, type WorkflowEngine } from "./workflow-engine.js";

type Db = Pick<DatabaseSync, "exec" | "prepare">;
export const MAX_ACTIVE_WORKFLOWS = 20;
export interface DraftSource { get(ownerId: string, id: string): { draft: WorkflowDraft; revision: number } | null }
export interface ActivationRow { owner_id: string; workflow_id: string; revision: number; trigger_type: string; trigger_json: string; graph_json: string; webhook_token: string | null; activated_at: number }
export interface ActivationView { workflowId: string; revision: number; triggerType: string; activatedAt: number; webhookPath: string | null; nextAt: number | null }
export interface TriggerProbes {
  /** Mails received by a companion after `after` (id, from, subject, text, received_at). */
  mailsSince(botId: string, ownerId: string, after: number): { id: string; from: string; subject: string; text: string; at: number }[];
  /** The companion's folder: path → modified time. */
  folder(botId: string, ownerId: string, folder: string): Record<string, number> | null;
}

const json = <T>(s: string | null | undefined, fallback: T): T => { if (!s) return fallback; try { return JSON.parse(s) as T; } catch { return fallback; } };

export function createWorkflowService(o: { db: Db; engine: WorkflowEngine; drafts: DraftSource; probes: TriggerProbes; clock?: () => number }) {
  const { db, engine, drafts, probes } = o;
  const clock = o.clock ?? Date.now;
  const activation = (ownerId: string, id: string) => db.prepare("SELECT * FROM workflow_activations WHERE owner_id = ? AND workflow_id = ?").get(ownerId, id) as ActivationRow | undefined;
  const stateOf = (r: ActivationRow) => json<Record<string, unknown>>((db.prepare("SELECT state_json FROM workflow_trigger_state WHERE owner_id = ? AND workflow_id = ?").get(r.owner_id, r.workflow_id) as { state_json: string } | undefined)?.state_json, {});
  const saveState = (r: ActivationRow, state: Record<string, unknown>) => db.prepare("INSERT INTO workflow_trigger_state (owner_id, workflow_id, state_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, workflow_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at").run(r.owner_id, r.workflow_id, JSON.stringify(state), clock());
  const triggerOf = (d: WorkflowDraft) => d.nodes.find((n) => isTriggerType(typeOf(n)))!;
  const nextAt = (r: ActivationRow, state: Record<string, unknown>): number | null => {
    if (r.trigger_type !== "trigger.schedule") return null;
    const c = json<{ cron?: string; timezone?: string }>(r.trigger_json, {});
    return nextRun(c.cron ?? "", c.timezone || "Europe/Paris", Number(state.lastSlot) || r.activated_at);
  };
  const viewOf = (r: ActivationRow): ActivationView => ({ workflowId: r.workflow_id, revision: r.revision, triggerType: r.trigger_type, activatedAt: r.activated_at, webhookPath: r.webhook_token ? `/api/workflow-hooks/${r.webhook_token}` : null, nextAt: nextAt(r, stateOf(r)) });

  function activate(ownerId: string, workflowId: string): ActivationView {
    const item = drafts.get(ownerId, workflowId);
    if (!item) throw new WorkflowRunError(404, "Workflow not found.");
    const v = validateWorkflowGraph(item.draft);
    if (!v.ok) throw new WorkflowRunError(400, v.errors.join("; "));
    if (v.issues.length) throw new WorkflowRunError(400, `Complete the workflow before activating it: ${v.issues.slice(0, 3).map((i) => `${i.nodeId}.${i.field} ${i.problem}`).join("; ")}`);
    const trigger = triggerOf(item.draft);
    const type = typeOf(trigger);
    const config = trigger.config ?? {};
    if (type === "trigger.schedule") {
      try { parseCron(String(config.cron)); } catch { throw new WorkflowRunError(400, "Invalid schedule."); }
      if (config.timezone && !isValidTimezone(String(config.timezone))) throw new WorkflowRunError(400, "Unknown time zone.");
    }
    const existing = activation(ownerId, workflowId);
    if (!existing) {
      const n = (db.prepare("SELECT COUNT(*) AS n FROM workflow_activations WHERE owner_id = ?").get(ownerId) as { n: number }).n;
      if (n >= MAX_ACTIVE_WORKFLOWS) throw new WorkflowRunError(429, `At most ${MAX_ACTIVE_WORKFLOWS} active workflows.`);
    }
    const token = type === "trigger.webhook" ? (existing?.webhook_token ?? "wh_" + randomBytes(24).toString("base64url")) : null;
    const at = clock();
    db.prepare(`INSERT INTO workflow_activations (owner_id, workflow_id, revision, trigger_type, trigger_json, graph_json, webhook_token, activated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner_id, workflow_id) DO UPDATE SET revision = excluded.revision, trigger_type = excluded.trigger_type, trigger_json = excluded.trigger_json, graph_json = excluded.graph_json, webhook_token = excluded.webhook_token, activated_at = excluded.activated_at`)
      .run(ownerId, workflowId, item.revision, type, JSON.stringify(config), JSON.stringify(item.draft), token, at);
    const row = activation(ownerId, workflowId)!;
    // Start watching from now: earlier mails, files and slots are not replayed.
    const state: Record<string, unknown> = { lastSlot: at, mailAfter: at };
    if (type === "trigger.file") state.files = probes.folder(String(config.botId), ownerId, String(config.folder)) ?? {};
    saveState(row, state);
    return viewOf(row);
  }
  function deactivate(ownerId: string, workflowId: string): boolean {
    return Number(db.prepare("DELETE FROM workflow_activations WHERE owner_id = ? AND workflow_id = ?").run(ownerId, workflowId).changes) > 0;
  }
  const start = (r: ActivationRow, payload: unknown, key: string) => {
    try { return engine.startRun(r.owner_id, { draft: json<WorkflowDraft>(r.graph_json, null as unknown as WorkflowDraft), revision: r.revision, triggerType: r.trigger_type, payload, idempotencyKey: key }); }
    catch (e) { if (e instanceof WorkflowRunError) return null; throw e; }
  };

  /** One pass over every activation's schedule, mailbox and folder (the server calls it every 15 s). */
  function tickTriggers(): number {
    let started = 0;
    const rows = db.prepare("SELECT * FROM workflow_activations WHERE trigger_type IN ('trigger.schedule','trigger.email','trigger.file')").all() as unknown as ActivationRow[];
    for (const r of rows) {
      const state = stateOf(r);
      const c = json<Record<string, unknown>>(r.trigger_json, {});
      if (r.trigger_type === "trigger.schedule") {
        const due = nextAt(r, state);
        if (due !== null && due <= clock()) {
          // Missed slots while the server was off are not all replayed: the latest due slot runs once.
          let slot = due;
          for (let n = nextRun(String(c.cron), String(c.timezone || "Europe/Paris"), slot); n !== null && n <= clock(); n = nextRun(String(c.cron), String(c.timezone || "Europe/Paris"), slot)) slot = n;
          if (start(r, { slot: new Date(slot).toISOString() }, `cron:${slot}`)?.created) started++;
          saveState(r, { ...state, lastSlot: slot });
        }
      } else if (r.trigger_type === "trigger.email") {
        const mails = probes.mailsSince(String(c.botId), r.owner_id, Number(state.mailAfter) || r.activated_at);
        let after = Number(state.mailAfter) || r.activated_at;
        for (const m of mails.slice(0, 20)) {
          after = Math.max(after, m.at);
          if (c.fromContains && !m.from.toLowerCase().includes(String(c.fromContains).toLowerCase())) continue;
          if (c.subjectContains && !m.subject.toLowerCase().includes(String(c.subjectContains).toLowerCase())) continue;
          if (start(r, { from: m.from, subject: m.subject, text: m.text.slice(0, 20_000), receivedAt: m.at }, `mail:${m.id}`)?.created) started++;
        }
        saveState(r, { ...state, mailAfter: after });
      } else if (r.trigger_type === "trigger.file") {
        const now = probes.folder(String(c.botId), r.owner_id, String(c.folder));
        if (!now) continue;
        const before = (state.files ?? {}) as Record<string, number>;
        const fresh = Object.entries(now).filter(([p, m]) => before[p] !== m).map(([p]) => p);
        if (fresh.length) {
          const key = "file:" + createHash("sha256").update(JSON.stringify(fresh.map((p) => [p, now[p]]))).digest("hex").slice(0, 32);
          if (start(r, { files: fresh.slice(0, 30), count: fresh.length }, key)?.created) started++;
        }
        saveState(r, { ...state, files: now });
      }
    }
    return started;
  }

  /** An internal app event (board task done, routine failed…): the matching active workflows start. */
  function onEvent(e: { type: string; userId: string; subjectId: string; label: string; cause?: string; at?: number }): number {
    if (e.cause === "trigger") return 0;
    let started = 0;
    const rows = db.prepare("SELECT * FROM workflow_activations WHERE owner_id = ? AND trigger_type = 'trigger.event'").all(e.userId) as unknown as ActivationRow[];
    for (const r of rows) {
      const c = json<Record<string, unknown>>(r.trigger_json, {});
      if (c.event !== e.type || (c.subjectId && c.subjectId !== e.subjectId)) continue;
      if (start(r, { event: e.type, subjectId: e.subjectId, label: e.label }, `event:${e.type}:${e.subjectId}:${e.at ?? clock()}`)?.created) started++;
    }
    return started;
  }

  /** A webhook delivery. Unknown token: null (the route answers 404 without saying more). */
  function onWebhook(token: string, payload: unknown, deliveryId?: string): { runId: string; created: boolean } | null {
    if (!/^wh_[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const r = db.prepare("SELECT * FROM workflow_activations WHERE webhook_token = ?").get(token) as ActivationRow | undefined;
    if (!r) return null;
    const key = deliveryId && /^[A-Za-z0-9._:-]{1,120}$/.test(deliveryId) ? `hook:${deliveryId}` : `hook:${randomBytes(12).toString("hex")}`;
    const res = engine.startRun(r.owner_id, { draft: json<WorkflowDraft>(r.graph_json, null as unknown as WorkflowDraft), revision: r.revision, triggerType: r.trigger_type, payload, idempotencyKey: key });
    return { runId: res.run.id, created: res.created };
  }

  return {
    activate, deactivate, tickTriggers, onEvent, onWebhook,
    activationOf(ownerId: string, workflowId: string): ActivationView | null { const r = activation(ownerId, workflowId); return r ? viewOf(r) : null; },
    activations(ownerId: string): ActivationView[] { return (db.prepare("SELECT * FROM workflow_activations WHERE owner_id = ?").all(ownerId) as unknown as ActivationRow[]).map(viewOf); },
  };
}
export type WorkflowService = ReturnType<typeof createWorkflowService>;
