/**
 * WF02 — the persistent workflow execution engine (native SKLUBOT, no n8n code).
 *
 * Runs and steps live in SQLite (migration workflow-runs). A run moves through
 *   queued → running → (waiting_approval | paused | retrying) → completed | failed | cancelled
 * and is advanced by whichever server process holds its LEASE (transactional, time-bound, renewed while a step works):
 * a restarted server simply leases the run again once the old lease ran out, and `recover()` frees the leases of a
 * previous process at boot. Each step has its own idempotency key; a step with an outside effect writes an outbox row
 * (workflow_effects) before acting and records its result in the same transaction that completes the step, so a replay
 * after a crash reuses the result and never acts twice; an effect started but never recorded is failed as "uncertain"
 * for the owner to check, never retried blindly.
 *
 * Safety rules enforced here, not in the UI:
 *  - an outside action (send, post, pay, delete, an app write, a non-GET HTTP request) and every human.approval node wait
 *    for a decision bound to run + node + step + payload hash + workflow revision; a different payload needs a new one;
 *  - editing the workflow revokes its pending approvals and cancels the runs waiting on them (revokeForWorkflow);
 *  - limits: per-run steps and duration, bounded loops (50), per-owner concurrency, queued runs and runs per day.
 */
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isExternal, isTriggerType, nodeDef } from "./clientshared/workflownodes.js";
import { executeNode, NodeError, resolveInput, type ExecutorDeps } from "./workflow-executors.js";
import { DEFAULT_MAX_DURATION_SEC, DEFAULT_MAX_STEPS, handleOf, loopBodies, typeOf, validateWorkflowGraph, type WorkflowDraft, type WorkflowNode } from "./workflow-graph.js";
import { redact } from "./workflow-redact.js";

type Db = Pick<DatabaseSync, "exec" | "prepare">;
export const RUN_STATES = ["queued", "running", "waiting_approval", "paused", "retrying", "completed", "failed", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATES)[number];
export type StepStatus = "queued" | "running" | "waiting_approval" | "sleeping" | "retrying" | "completed" | "failed" | "skipped" | "cancelled";
const FINAL_RUN = new Set<RunStatus>(["completed", "failed", "cancelled"]);
const FINAL_STEP = new Set<StepStatus>(["completed", "failed", "skipped", "cancelled"]);

export interface EngineLimits { maxConcurrentPerOwner: number; maxQueuedPerOwner: number; maxRunsPerDay: number; leaseMs: number; backoffMs: number; maxParallelRuns: number }
export const DEFAULT_LIMITS: EngineLimits = { maxConcurrentPerOwner: 3, maxQueuedPerOwner: 50, maxRunsPerDay: 200, leaseMs: 30_000, backoffMs: 5_000, maxParallelRuns: 4 };

export class WorkflowRunError extends Error { constructor(public readonly status: 400 | 404 | 409 | 429, message: string) { super(message); } }

export interface RunRow { id: string; owner_id: string; workflow_id: string; revision: number; name: string; graph_json: string; status: RunStatus; trigger_type: string; trigger_json: string; idempotency_key: string; cancel_requested: number; lease_owner: string | null; lease_until: number; wake_at: number; error: string; report_json: string | null; cost_usd: number; created_at: number; started_at: number | null; finished_at: number | null; updated_at: number }
export interface StepRow { run_id: string; step_key: string; node_id: string; owner_id: string; status: StepStatus; handles_json: string; attempt: number; next_at: number; idempotency_key: string; input_json: string | null; output_json: string | null; logs_json: string; error: string; cost_usd: number; started_at: number | null; finished_at: number | null }
export interface ApprovalRow { id: string; owner_id: string; run_id: string; workflow_id: string; revision: number; node_id: string; step_key: string; payload_hash: string; summary_json: string; status: "pending" | "approved" | "rejected" | "revoked" | "expired"; created_at: number; decided_at: number | null }

export interface RunView {
  id: string; workflowId: string; revision: number; name: string; status: RunStatus; triggerType: string; error: string; costUsd: number;
  createdAt: number; startedAt: number | null; finishedAt: number | null; durationMs: number | null; report: unknown;
  steps?: { key: string; nodeId: string; status: StepStatus; attempt: number; input: unknown; output: unknown; logs: string[]; error: string; costUsd: number; startedAt: number | null; finishedAt: number | null; durationMs: number | null }[];
  approvals?: ApprovalView[];
}
export interface ApprovalView { id: string; runId: string; workflowId: string; nodeId: string; stepKey: string; payloadHash: string; summary: unknown; status: ApprovalRow["status"]; createdAt: number; decidedAt: number | null }

const json = <T>(s: string | null | undefined, fallback: T): T => { if (!s) return fallback; try { return JSON.parse(s) as T; } catch { return fallback; } };
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
export const payloadHash = (runId: string, stepKey: string, nodeId: string, type: string, input: unknown) => createHash("sha256").update(stable({ runId, stepKey, nodeId, type, input })).digest("hex");
const DAY = 86_400_000;

export function createWorkflowEngine(o: { db: Db; deps: ExecutorDeps; instanceId?: string; clock?: () => number; limits?: Partial<EngineLimits> }) {
  const db = o.db;
  const instance = o.instanceId ?? "wfe_" + randomUUID().slice(0, 12);
  const clock = o.clock ?? Date.now;
  const L: EngineLimits = { ...DEFAULT_LIMITS, ...o.limits };
  const controllers = new Map<string, AbortController>();
  const listeners: ((ownerId: string, runId: string) => void)[] = [];
  const changed = (ownerId: string, runId: string) => { for (const fn of listeners) { try { fn(ownerId, runId); } catch { /* a listener never breaks the engine */ } } };

  const tx = <T>(fn: () => T): T => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };
  const runRow = (id: string) => db.prepare("SELECT * FROM workflow_runs WHERE id = ?").get(id) as RunRow | undefined;
  const ownedRun = (ownerId: string, id: string) => db.prepare("SELECT * FROM workflow_runs WHERE id = ? AND owner_id = ?").get(id, ownerId) as RunRow | undefined;
  const stepsOf = (runId: string) => db.prepare("SELECT * FROM workflow_steps WHERE run_id = ? ORDER BY COALESCE(started_at, 0), rowid").all(runId) as unknown as StepRow[];
  const setRun = (id: string, fields: Partial<RunRow>) => {
    const keys = Object.keys(fields);
    db.prepare(`UPDATE workflow_runs SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => (fields as Record<string, string | number | null>)[k]!), clock(), id);
  };
  const setStep = (runId: string, key: string, fields: Partial<StepRow>) => {
    const keys = Object.keys(fields);
    db.prepare(`UPDATE workflow_steps SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE run_id = ? AND step_key = ?`).run(...keys.map((k) => (fields as Record<string, string | number | null>)[k]!), runId, key);
  };
  const appendLog = (runId: string, key: string, line: string) => {
    const row = db.prepare("SELECT logs_json FROM workflow_steps WHERE run_id = ? AND step_key = ?").get(runId, key) as { logs_json: string } | undefined;
    const logs = json<string[]>(row?.logs_json, []);
    logs.push(`${new Date(clock()).toISOString()} ${String(redact(line))}`.slice(0, 500));
    setStep(runId, key, { logs_json: JSON.stringify(logs.slice(-100)) });
  };

  // ── Starting runs ─────────────────────────────────────────────────────────────────────────────────────────────
  function startRun(ownerId: string, a: { draft: WorkflowDraft; revision: number; triggerType: string; payload?: unknown; idempotencyKey?: string }): { run: RunView; created: boolean } {
    const v = validateWorkflowGraph(a.draft);
    if (!v.ok) throw new WorkflowRunError(400, v.errors.join("; "));
    if (v.issues.length) throw new WorkflowRunError(400, `Workflow is not ready: ${v.issues.slice(0, 3).map((i) => `${i.nodeId}.${i.field} ${i.problem}`).join("; ")}`);
    if (a.draft.ownerId !== ownerId) throw new WorkflowRunError(404, "Workflow not found.");
    const key = (a.idempotencyKey ?? "run_" + randomUUID()).slice(0, 200);
    return tx(() => {
      const existing = db.prepare("SELECT * FROM workflow_runs WHERE owner_id = ? AND workflow_id = ? AND idempotency_key = ?").get(ownerId, a.draft.id, key) as RunRow | undefined;
      if (existing) return { run: view(existing), created: false };
      const at = clock();
      const today = (db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND created_at > ?").get(ownerId, at - DAY) as { n: number }).n;
      if (today >= L.maxRunsPerDay) throw new WorkflowRunError(429, `Daily run quota reached (${L.maxRunsPerDay}).`);
      const queued = (db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND status IN ('queued','running','retrying','waiting_approval','paused')").get(ownerId) as { n: number }).n;
      if (queued >= L.maxQueuedPerOwner) throw new WorkflowRunError(429, "Too many unfinished runs.");
      const id = "wfr_" + randomUUID().replace(/-/g, "").slice(0, 20);
      const payload = JSON.stringify(redact(a.payload ?? {}, 0, 50_000));
      db.prepare(`INSERT INTO workflow_runs (id, owner_id, workflow_id, revision, name, graph_json, status, trigger_type, trigger_json, idempotency_key, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`).run(id, ownerId, a.draft.id, a.revision, (a.draft.name ?? "").slice(0, 120), JSON.stringify(a.draft), a.triggerType, payload, key, at, at);
      return { run: view(runRow(id)!), created: true };
    });
  }

  // ── Leasing ───────────────────────────────────────────────────────────────────────────────────────────────────
  function leaseNext(): RunRow | null {
    return tx(() => {
      const t = clock();
      const candidates = db.prepare(`SELECT * FROM workflow_runs WHERE (status IN ('queued','running','retrying') OR cancel_requested = 1 AND status NOT IN ('completed','failed','cancelled'))
        AND wake_at <= ? AND lease_until < ? ORDER BY wake_at, created_at LIMIT 25`).all(t, t) as unknown as RunRow[];
      for (const r of candidates) {
        const busy = (db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND lease_until >= ? AND id != ?").get(r.owner_id, t, r.id) as { n: number }).n;
        if (busy >= L.maxConcurrentPerOwner && !r.cancel_requested) continue;
        const res = db.prepare("UPDATE workflow_runs SET lease_owner = ?, lease_until = ? WHERE id = ? AND lease_until < ?").run(instance, t + L.leaseMs, r.id, t);
        if (Number(res.changes) === 1) return runRow(r.id)!;
      }
      return null;
    });
  }
  const renew = (id: string) => db.prepare("UPDATE workflow_runs SET lease_until = ? WHERE id = ? AND lease_owner = ?").run(clock() + L.leaseMs, id, instance);
  const release = (id: string) => db.prepare("UPDATE workflow_runs SET lease_owner = NULL, lease_until = 0 WHERE id = ? AND lease_owner = ?").run(id, instance);
  const stillMine = (id: string) => { const r = runRow(id); return !!r && r.lease_owner === instance; };

  /** At boot: the leases of a previous process are freed, so its runs resume at once. */
  function recover(): number {
    const res = db.prepare("UPDATE workflow_runs SET lease_owner = NULL, lease_until = 0 WHERE lease_owner IS NOT NULL AND lease_owner != ? AND status NOT IN ('completed','failed','cancelled')").run(instance);
    return Number(res.changes);
  }

  // ── Graph evaluation ──────────────────────────────────────────────────────────────────────────────────────────
  type Action = { kind: "skip" | "ready"; key: string; node: WorkflowNode; loop?: string; index?: number };
  function plan(draft: WorkflowDraft, steps: Map<string, StepRow>): { action: Action | null; done: boolean } {
    const byId = new Map(draft.nodes.map((n) => [n.id, n]));
    const bodies = loopBodies(draft.nodes, draft.edges);
    const inBody = new Map<string, string>();
    for (const [loop, body] of bodies) for (const id of body) inBody.set(id, loop);
    const order = validateWorkflowGraph(draft).order;
    const keyOf = (id: string, loop?: string, index?: number) => (loop && inBody.get(id) === loop ? `${id}@${loop}:${index}` : id);
    const loopCount = (loop: string) => { const s = steps.get(loop); return s?.status === "completed" ? (json<{ count?: number }>(s.output_json, {}).count ?? 0) : -1; };
    const bodyFinal = (loop: string) => {
      const n = loopCount(loop);
      if (n < 0) return false;
      for (let i = 0; i < n; i++) for (const id of bodies.get(loop)!) { const s = steps.get(`${id}@${loop}:${i}`); if (!s || !FINAL_STEP.has(s.status)) return false; }
      return true;
    };
    const edgeState = (e: WorkflowDraft["edges"][number], loop?: string, index?: number): "pending" | "active" | "inactive" => {
      const src = byId.get(e.source)!;
      const s = steps.get(keyOf(e.source, loop, index));
      if (!s || !FINAL_STEP.has(s.status)) return "pending";
      if (s.status === "skipped") return "inactive";
      if (s.status !== "completed") return "pending";
      const h = handleOf(e, src);
      if (typeOf(src) === "logic.loop") return h === "each" ? (loop === src.id ? "active" : "inactive") : bodyFinal(src.id) ? "active" : "pending";
      return json<string[]>(s.handles_json, []).includes(h) ? "active" : "inactive";
    };
    const consider = (id: string, loop?: string, index?: number): Action | null => {
      const key = keyOf(id, loop, index);
      const s = steps.get(key);
      if (s && s.status !== "queued") return null;
      const node = byId.get(id)!;
      const incoming = draft.edges.filter((e) => e.target === id);
      if (!incoming.length) return { kind: "ready", key, node, loop, index };
      const states = incoming.map((e) => edgeState(e, loop, index));
      if (states.includes("pending")) return null;
      return { kind: states.includes("active") ? "ready" : "skip", key, node, loop, index };
    };
    let allFinal = true;
    for (const id of order) {
      if (inBody.has(id)) continue;
      const s = steps.get(id);
      if (!s || !FINAL_STEP.has(s.status)) allFinal = false;
      const a = consider(id);
      if (a) return { action: a, done: false };
    }
    for (const [loop, body] of bodies) {
      const n = loopCount(loop);
      for (let i = 0; i < n; i++) for (const id of order) {
        if (!body.has(id)) continue;
        const a = consider(id, loop, i);
        if (a) return { action: a, done: false };
        const s = steps.get(keyOf(id, loop, i));
        if (!s || !FINAL_STEP.has(s.status)) allFinal = false;
      }
    }
    return { action: null, done: allFinal };
  }

  function scopeFor(run: RunRow, draft: WorkflowDraft, steps: Map<string, StepRow>, a: Action): Record<string, unknown> {
    const nodes: Record<string, unknown> = {};
    for (const s of steps.values()) if (s.status === "completed" && !s.step_key.includes("@")) nodes[s.node_id] = json(s.output_json, null);
    let item: unknown, index: number | undefined;
    if (a.loop !== undefined && a.index !== undefined) {
      const suffix = `@${a.loop}:${a.index}`;
      for (const s of steps.values()) if (s.status === "completed" && s.step_key.endsWith(suffix)) nodes[s.node_id] = json(s.output_json, null);
      item = json<{ items?: unknown[] }>(steps.get(a.loop)?.output_json, {}).items?.[a.index];
      index = a.index;
    }
    const parents: Record<string, unknown> = {};
    for (const e of draft.edges) if (e.target === a.node.id && nodes[e.source] !== undefined) parents[e.source] = nodes[e.source];
    return { trigger: { type: run.trigger_type, payload: json(run.trigger_json, {}) }, nodes, item, index, parents, run: { id: run.id, workflowId: run.workflow_id } };
  }

  const ensureStep = (run: RunRow, a: Action) => {
    db.prepare("INSERT OR IGNORE INTO workflow_steps (run_id, step_key, node_id, owner_id, status, idempotency_key) VALUES (?, ?, ?, ?, 'queued', ?)")
      .run(run.id, a.key, a.node.id, run.owner_id, createHash("sha256").update(`${run.id}|${a.key}`).digest("hex"));
  };

  // ── Running one step ──────────────────────────────────────────────────────────────────────────────────────────
  /** "continue": look for the next step; "stop": the run waits (approval, sleep, retry) or ended. */
  async function runStep(run: RunRow, draft: WorkflowDraft, steps: Map<string, StepRow>, a: Action): Promise<"continue" | "stop"> {
    ensureStep(run, a);
    if (a.kind === "skip") { setStep(run.id, a.key, { status: "skipped", finished_at: clock() }); return "continue"; }
    const step = db.prepare("SELECT * FROM workflow_steps WHERE run_id = ? AND step_key = ?").get(run.id, a.key) as unknown as StepRow;
    const type = typeOf(a.node);
    const def = nodeDef(type)!;
    const config = a.node.config ?? {};
    const scope = scopeFor(run, draft, steps, a);
    const input = isTriggerType(type) ? {} : resolveInput(config, scope);
    const t = clock();
    if (!step.started_at) setStep(run.id, a.key, { started_at: t });
    setStep(run.id, a.key, { input_json: JSON.stringify(redact(input)) });

    // Wait node: sleeps without holding the lease.
    if (type === "logic.wait") {
      if (!step.next_at) {
        const at = t + Math.min(7 * 86400, Math.max(1, Number(input.seconds) || 1)) * 1000;
        setStep(run.id, a.key, { status: "sleeping", next_at: at });
        appendLog(run.id, a.key, `waiting until ${new Date(at).toISOString()}`);
        setRun(run.id, { status: "running", wake_at: at });
        return "stop";
      }
      if (t < step.next_at) { setRun(run.id, { status: "running", wake_at: step.next_at }); return "stop"; }
    }

    // Human approval bound to run + node + step + payload hash.
    if (type === "human.approval" || isExternal(type, config)) {
      const hash = payloadHash(run.id, a.key, a.node.id, type, input);
      const last = db.prepare("SELECT * FROM workflow_approvals WHERE run_id = ? AND step_key = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(run.id, a.key) as ApprovalRow | undefined;
      if (last?.status === "rejected" && last.payload_hash === hash) {
        setStep(run.id, a.key, { status: "failed", error: "Refused by the owner.", finished_at: t });
        finishRun(run, "failed", "Refused by the owner.");
        return "stop";
      }
      if (!(last?.status === "approved" && last.payload_hash === hash)) {
        if (!(last?.status === "pending" && last.payload_hash === hash)) {
          if (last?.status === "pending") db.prepare("UPDATE workflow_approvals SET status = 'revoked', decided_at = ? WHERE id = ?").run(t, last.id);
          const summary = { type, label: a.node.label, external: isExternal(type, config), input: redact(input, 0, 4000) };
          db.prepare(`INSERT INTO workflow_approvals (id, owner_id, run_id, workflow_id, revision, node_id, step_key, payload_hash, summary_json, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`).run("wfa_" + randomUUID().replace(/-/g, "").slice(0, 20), run.owner_id, run.id, run.workflow_id, run.revision, a.node.id, a.key, hash, JSON.stringify(summary), t);
          appendLog(run.id, a.key, "waiting for the owner's approval");
        }
        setStep(run.id, a.key, { status: "waiting_approval" });
        setRun(run.id, { status: "waiting_approval", wake_at: 0 });
        return "stop";
      }
    }

    // Outbox for steps with an outside effect.
    const effectful = !def.replayable;
    if (effectful) {
      const eff = db.prepare("SELECT * FROM workflow_effects WHERE idempotency_key = ?").get(step.idempotency_key) as { state: string; output_json: string | null } | undefined;
      if (eff?.state === "done") {
        appendLog(run.id, a.key, "result already recorded: reused, not executed again");
        completeStep(run, a.key, json(eff.output_json, null), json<string[]>(step.handles_json, []).length ? json<string[]>(step.handles_json, []) : def.handles, 0);
        return "continue";
      }
      if (eff?.state === "started") {
        setStep(run.id, a.key, { status: "failed", error: "Uncertain: the server stopped while this action ran. Check the result before running again.", finished_at: t });
        finishRun(run, "failed", "An action may or may not have happened (server restart). Check it, then start a new run.");
        return "stop";
      }
      db.prepare("INSERT INTO workflow_effects (idempotency_key, owner_id, run_id, state, created_at) VALUES (?, ?, ?, 'started', ?)").run(step.idempotency_key, run.owner_id, run.id, t);
    }

    setStep(run.id, a.key, { status: "running", attempt: step.attempt + 1 });
    if (run.status !== "running") setRun(run.id, { status: "running" });
    const ctrl = new AbortController();
    controllers.set(run.id, ctrl);
    const beat = setInterval(() => renew(run.id), Math.max(1000, Math.floor(L.leaseMs / 3)));
    beat.unref?.();
    try {
      const r = await executeNode(type, { ownerId: run.owner_id, runId: run.id, nodeId: a.node.id, input, config, scope, signal: ctrl.signal, log: (line) => appendLog(run.id, a.key, line) }, o.deps);
      if (!stillMine(run.id)) return "stop";
      tx(() => {
        if (effectful) db.prepare("UPDATE workflow_effects SET state = 'done', output_json = ?, done_at = ? WHERE idempotency_key = ?").run(JSON.stringify(redact(r.output)), clock(), step.idempotency_key);
        completeStep(run, a.key, r.output, r.handles ?? def.handles, r.costUsd ?? 0);
      });
      return "continue";
    } catch (e) {
      if (effectful) db.prepare("DELETE FROM workflow_effects WHERE idempotency_key = ? AND state = 'started'").run(step.idempotency_key);
      const msg = ctrl.signal.aborted ? "Cancelled." : String((e as Error)?.message ?? e).slice(0, 500);
      appendLog(run.id, a.key, `error: ${msg}`);
      const retryable = !ctrl.signal.aborted && !(e instanceof NodeError && !e.retryable);
      if (retryable && step.attempt + 1 <= def.retries) {
        const at = clock() + L.backoffMs * 2 ** step.attempt;
        setStep(run.id, a.key, { status: "retrying", next_at: at, error: msg });
        setRun(run.id, { status: "retrying", wake_at: at });
        return "stop";
      }
      setStep(run.id, a.key, { status: ctrl.signal.aborted ? "cancelled" : "failed", error: msg, finished_at: clock() });
      if (!ctrl.signal.aborted) finishRun(run, "failed", `${a.node.label}: ${msg}`);
      return "stop";
    } finally {
      clearInterval(beat);
      controllers.delete(run.id);
    }
  }

  function completeStep(run: RunRow, key: string, output: unknown, handles: string[], cost: number) {
    setStep(run.id, key, { status: "completed", output_json: JSON.stringify(redact(output, 0, 200_000)), handles_json: JSON.stringify(handles), error: "", cost_usd: cost, finished_at: clock(), next_at: 0 });
    if (cost) db.prepare("UPDATE workflow_runs SET cost_usd = cost_usd + ? WHERE id = ?").run(cost, run.id);
  }

  function finishRun(run: RunRow, status: "completed" | "failed" | "cancelled", error = "") {
    const t = clock();
    if (status !== "completed") db.prepare("UPDATE workflow_steps SET status = 'cancelled', finished_at = ? WHERE run_id = ? AND status IN ('queued','running','waiting_approval','sleeping','retrying')").run(t, run.id);
    db.prepare("UPDATE workflow_approvals SET status = 'revoked', decided_at = ? WHERE run_id = ? AND status = 'pending'").run(t, run.id);
    let report: string | null = null;
    if (status === "completed") {
      const draft = json<WorkflowDraft>(run.graph_json, { nodes: [] } as unknown as WorkflowDraft);
      const ids = new Set(draft.nodes.filter((n) => typeOf(n) === "report.summary").map((n) => n.id));
      const reports = stepsOf(run.id).filter((s) => ids.has(s.node_id) && s.status === "completed").map((s) => json(s.output_json, null));
      report = reports.length ? JSON.stringify(reports) : null;
    }
    setRun(run.id, { status, error: error.slice(0, 500), finished_at: t, wake_at: 0, report_json: report });
  }

  /** Advances one leased run as far as it can go now. */
  async function advance(run: RunRow): Promise<void> {
    try {
      const draft = json<WorkflowDraft | null>(run.graph_json, null);
      if (!draft) { finishRun(run, "failed", "Unreadable workflow snapshot."); return; }
      const maxSteps = draft.settings?.maxSteps ?? DEFAULT_MAX_STEPS;
      const maxMs = (draft.settings?.maxDurationSec ?? DEFAULT_MAX_DURATION_SEC) * 1000;
      if (!run.started_at) { setRun(run.id, { started_at: clock(), status: "running" }); run = runRow(run.id)!; }
      // Recovery: steps a dead process left "running".
      for (const s of stepsOf(run.id)) {
        if (s.status === "running") setStep(run.id, s.step_key, { status: "queued" });
        if ((s.status === "retrying" || s.status === "sleeping") && s.next_at <= clock()) setStep(run.id, s.step_key, { status: "queued", ...(s.status === "retrying" ? { next_at: 0 } : {}) });
      }
      for (let guard = 0; guard < 2000; guard++) {
        run = runRow(run.id)!;
        if (run.cancel_requested) { finishRun(run, "cancelled", "Cancelled by the owner."); return; }
        if (run.status === "paused" || FINAL_RUN.has(run.status)) return;
        if (run.started_at && clock() - run.started_at > maxMs) { finishRun(run, "failed", "Time limit reached."); return; }
        const steps = new Map(stepsOf(run.id).map((s) => [s.step_key, s]));
        if ([...steps.values()].filter((s) => s.status !== "skipped").length > maxSteps) { finishRun(run, "failed", `Step limit reached (${maxSteps}).`); return; }
        const pendingWake = [...steps.values()].filter((s) => (s.status === "retrying" || s.status === "sleeping") && s.next_at > clock());
        const waiting = [...steps.values()].some((s) => s.status === "waiting_approval");
        const { action, done } = plan(draft, steps);
        if (!action) {
          if (waiting) { setRun(run.id, { status: "waiting_approval", wake_at: 0 }); return; }
          if (pendingWake.length) { setRun(run.id, { status: pendingWake.some((s) => s.status === "retrying") ? "retrying" : "running", wake_at: Math.min(...pendingWake.map((s) => s.next_at)) }); return; }
          if ([...steps.values()].some((s) => s.status === "failed")) { finishRun(run, "failed", run.error || "A step failed."); return; }
          if (done) { finishRun(run, "completed"); return; }
          finishRun(run, "failed", "The run cannot continue (no step is ready).");
          return;
        }
        if (!stillMine(run.id)) return;
        renew(run.id);
        const next = await runStep(run, draft, steps, action);
        changed(run.owner_id, run.id);
        if (next === "stop") return;
      }
    } finally {
      release(run.id);
      changed(run.owner_id, run.id);
    }
  }

  let ticking = false;
  /** Leases and advances due runs (several at once). Returns how many runs were advanced. */
  async function tick(): Promise<number> {
    if (ticking) return 0;
    ticking = true;
    try {
      const batch: Promise<void>[] = [];
      for (let i = 0; i < L.maxParallelRuns; i++) { const r = leaseNext(); if (!r) break; batch.push(advance(r)); }
      await Promise.all(batch);
      return batch.length;
    } finally { ticking = false; }
  }
  /** Ticks until nothing is due (tests and the e2e script). */
  async function drain(max = 50): Promise<void> { for (let i = 0; i < max; i++) if (!(await tick())) return; }

  // ── Owner actions ─────────────────────────────────────────────────────────────────────────────────────────────
  function cancel(ownerId: string, runId: string): RunView {
    const r = ownedRun(ownerId, runId);
    if (!r) throw new WorkflowRunError(404, "Run not found.");
    if (FINAL_RUN.has(r.status)) return view(r);
    if (r.lease_owner && r.lease_until >= clock()) {
      setRun(r.id, { cancel_requested: 1 });
      controllers.get(r.id)?.abort();
    } else finishRun(r, "cancelled", "Cancelled by the owner.");
    changed(ownerId, runId);
    return view(runRow(runId)!);
  }
  function pause(ownerId: string, runId: string): RunView {
    const r = ownedRun(ownerId, runId);
    if (!r) throw new WorkflowRunError(404, "Run not found.");
    if (!["queued", "running", "retrying", "waiting_approval"].includes(r.status)) throw new WorkflowRunError(409, "This run cannot be paused now.");
    setRun(r.id, { status: "paused" });
    changed(ownerId, runId);
    return view(runRow(runId)!);
  }
  function resume(ownerId: string, runId: string): RunView {
    const r = ownedRun(ownerId, runId);
    if (!r) throw new WorkflowRunError(404, "Run not found.");
    if (r.status !== "paused") throw new WorkflowRunError(409, "This run is not paused.");
    setRun(r.id, { status: "queued", wake_at: 0 });
    changed(ownerId, runId);
    return view(runRow(runId)!);
  }
  /** The owner decides. `hash` must be the payload hash the owner saw: a decision is bound to that exact payload. */
  function decide(ownerId: string, approvalId: string, approve: boolean, hash: string): ApprovalView {
    return tx(() => {
      const a = db.prepare("SELECT * FROM workflow_approvals WHERE id = ? AND owner_id = ?").get(approvalId, ownerId) as ApprovalRow | undefined;
      if (!a) throw new WorkflowRunError(404, "Approval not found.");
      if (a.status !== "pending") throw new WorkflowRunError(409, `This approval is ${a.status}.`);
      if (a.payload_hash !== hash) throw new WorkflowRunError(409, "The payload changed: review it again.");
      const t = clock();
      db.prepare("UPDATE workflow_approvals SET status = ?, decided_at = ? WHERE id = ?").run(approve ? "approved" : "rejected", t, a.id);
      db.prepare("UPDATE workflow_steps SET status = 'queued' WHERE run_id = ? AND step_key = ? AND status = 'waiting_approval'").run(a.run_id, a.step_key);
      db.prepare("UPDATE workflow_runs SET status = 'queued', wake_at = 0, updated_at = ? WHERE id = ? AND status = 'waiting_approval'").run(t, a.run_id);
      changed(ownerId, a.run_id);
      return approvalView(db.prepare("SELECT * FROM workflow_approvals WHERE id = ?").get(a.id) as unknown as ApprovalRow);
    });
  }
  /** The workflow was edited: its pending approvals are revoked and the runs waiting on them are cancelled. */
  function revokeForWorkflow(ownerId: string, workflowId: string): number {
    const pending = db.prepare("SELECT * FROM workflow_approvals WHERE owner_id = ? AND workflow_id = ? AND status = 'pending'").all(ownerId, workflowId) as unknown as ApprovalRow[];
    const t = clock();
    for (const a of pending) {
      db.prepare("UPDATE workflow_approvals SET status = 'revoked', decided_at = ? WHERE id = ?").run(t, a.id);
      const r = runRow(a.run_id);
      if (r && !FINAL_RUN.has(r.status)) finishRun(r, "cancelled", "The workflow was edited: its pending approval was revoked.");
      changed(ownerId, a.run_id);
    }
    return pending.length;
  }

  // ── Views ─────────────────────────────────────────────────────────────────────────────────────────────────────
  function approvalView(a: ApprovalRow): ApprovalView {
    return { id: a.id, runId: a.run_id, workflowId: a.workflow_id, nodeId: a.node_id, stepKey: a.step_key, payloadHash: a.payload_hash, summary: json(a.summary_json, {}), status: a.status, createdAt: a.created_at, decidedAt: a.decided_at };
  }
  function view(r: RunRow, detail = false): RunView {
    const base: RunView = {
      id: r.id, workflowId: r.workflow_id, revision: r.revision, name: r.name, status: r.status, triggerType: r.trigger_type, error: r.error, costUsd: r.cost_usd,
      createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, durationMs: r.started_at ? (r.finished_at ?? clock()) - r.started_at : null, report: json(r.report_json, null),
    };
    if (!detail) return base;
    base.steps = stepsOf(r.id).map((s) => ({ key: s.step_key, nodeId: s.node_id, status: s.status, attempt: s.attempt, input: json(s.input_json, null), output: json(s.output_json, null), logs: json<string[]>(s.logs_json, []), error: s.error, costUsd: s.cost_usd, startedAt: s.started_at, finishedAt: s.finished_at, durationMs: s.started_at && s.finished_at ? s.finished_at - s.started_at : null }));
    base.approvals = (db.prepare("SELECT * FROM workflow_approvals WHERE run_id = ? ORDER BY created_at").all(r.id) as unknown as ApprovalRow[]).map(approvalView);
    return base;
  }
  return {
    instance, startRun, tick, drain, recover, cancel, pause, resume, decide, revokeForWorkflow,
    onChange: (fn: (ownerId: string, runId: string) => void) => { listeners.push(fn); },
    getRun(ownerId: string, runId: string): RunView | null { const r = ownedRun(ownerId, runId); return r ? view(r, true) : null; },
    listRuns(ownerId: string, workflowId?: string, limit = 50): RunView[] {
      const rows = (workflowId
        ? db.prepare("SELECT * FROM workflow_runs WHERE owner_id = ? AND workflow_id = ? ORDER BY created_at DESC LIMIT ?").all(ownerId, workflowId, limit)
        : db.prepare("SELECT * FROM workflow_runs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?").all(ownerId, limit)) as unknown as RunRow[];
      return rows.map((r) => view(r));
    },
    approvalOf(ownerId: string, id: string): ApprovalView | null {
      const a = db.prepare("SELECT * FROM workflow_approvals WHERE id = ? AND owner_id = ?").get(id, ownerId) as ApprovalRow | undefined;
      return a ? approvalView(a) : null;
    },
    pendingApprovals(ownerId: string): ApprovalView[] {
      return (db.prepare("SELECT * FROM workflow_approvals WHERE owner_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 100").all(ownerId) as unknown as ApprovalRow[]).map(approvalView);
    },
    stats(ownerId: string, since: number) {
      const n = (sql: string, ...p: (string | number)[]) => (db.prepare(sql).get(...p) as { n: number }).n;
      return {
        runsToday: n("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND created_at >= ?", ownerId, since),
        pendingApprovals: n("SELECT COUNT(*) AS n FROM workflow_approvals WHERE owner_id = ? AND status = 'pending'", ownerId),
        failuresToday: n("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND status = 'failed' AND created_at >= ?", ownerId, since),
        running: n("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id = ? AND status IN ('queued','running','retrying')", ownerId),
      };
    },
  };
}
export type WorkflowEngine = ReturnType<typeof createWorkflowEngine>;
