/**
 * Model Intelligence Center: what the central intelligence (Contabo orchestrator) offers and has measured. Sklubot builds
 * the screen only; the intelligence, the benchmarks and the learning live on the central server
 * (docs/intelligence/CARTOGRAPHIE-AI-OS.md). Nothing is measured, scored or learnt here. Owner and operators only.
 *
 * Read with the bots' own client key, server side (contabo-orchestrator.ts), the orchestrator's read API for the
 * Sklubot screens (contabo docs/INTELLIGENCE-CENTER.md, orchestrator 0.9.1):
 *   GET /v1/capabilities            state, modes, queue, tokens used over 24 h and the daily cap, memory enabled
 *   GET /v1/bench/summary           the central benchmark registry, per suite, model, method and level
 *   GET /v1/memory/procedures       L2 procedures (proposed / active / retired), when this client's memory is enabled
 *   GET /v1/memory/summary          L1 experiences per method: technical figures only, never a conversation
 *   POST /v1/memory/procedures/{slug}/{version}/activate|retire   the owner's decision
 * The model grid stays « to evaluate » (score null): no central benchmark is tied to its criteria yet.
 */
import type { Hono } from "hono";
import { isOperator } from "./hosted.js";
import { body, fail } from "./routeinput.js";
import { OrchestratorError, orchestratorCapabilities, orchestratorRequest, readOrchestratorConfig, type Capabilities, type OrchestratorConfig } from "./contabo-orchestrator.js";

export const IC_CRITERIA = ["coding", "reasoning", "research", "speed", "reliability", "cost", "autonomy", "tools"] as const;
export type IcCriterion = (typeof IC_CRITERIA)[number];
/** The models followed. `main`: the main engine (Qwen stays the main engine). */
export const IC_MODELS = [
  { id: "qwen4", name: "Qwen4", main: true },
  { id: "claude", name: "Claude", main: false },
  { id: "codex", name: "Codex", main: false },
  { id: "open-source", name: null, main: false },
] as const;

export type IcBrainState = "ready" | "busy" | "not_configured" | "invalid" | "unauthorized" | "timeout" | "offline" | "failed";
export interface IcBrain {
  state: IcBrainState; version: string | null; model: string | null; modes: string[]; active: number; queued: number; checkedAt: number;
  tokens24h: number | null; dailyTokens: number | null; memory: boolean;
}
export interface IcModelRow { id: string; name: string | null; main: boolean; scores: Record<IcCriterion, number | null> }
/** A section read from the central server: its rows, or why there are none. */
export type IcSection<T> = { state: "ok"; rows: T[] } | { state: "not_enabled" | "unavailable" | "offline" };
export interface IcBenchGroup { suite: string; model: string; method: string; level: string; runs: number; succeeded: number; exactRate: number | null; medianSeconds: number | null; last: string | null }
export interface IcProcedure { slug: string; version: number; stage: string; title: string; body: string; status: "proposed" | "active" | "retired"; updated: string | null }
export interface IcMethod { method: string; missions: number; successRate: number | null; meanSeconds: number | null; meanCalls: number | null }
export interface IcView {
  brain: IcBrain;
  criteria: readonly IcCriterion[];
  models: IcModelRow[];
  bench: IcSection<IcBenchGroup>;
  procedures: IcSection<IcProcedure>;
  experiences: IcSection<IcMethod>;
}

// ── Reading the central server ─────────────────────────────────────────────────────────────────────────────────────
type Probe = { caps: (c: OrchestratorConfig) => Promise<Capabilities>; get: (c: OrchestratorConfig, path: string) => Promise<Record<string, unknown>>; post: (c: OrchestratorConfig, path: string) => Promise<Record<string, unknown>> };
let probe: Probe = {
  caps: (c) => orchestratorCapabilities(c),
  get: (c, path) => orchestratorRequest(c, "GET", path),
  post: (c, path) => orchestratorRequest(c, "POST", path),
};
const CACHE_MS = 15_000;
let cached: { at: number; view: Omit<IcView, "criteria" | "models"> } | null = null;
let pending: Promise<Omit<IcView, "criteria" | "models">> | null = null;
export const _resetIntelCenter = () => { cached = null; pending = null; };
/** Tests: replace the calls to the orchestrator (a function alone replaces the capabilities call). */
export const _setIntelProbe = (p: Partial<Probe> | Probe["caps"]) => {
  probe = { caps: () => Promise.reject(new OrchestratorError("orchestrator_unavailable")), get: () => Promise.reject(new OrchestratorError("orchestrator_refused", "not_found")), post: () => Promise.reject(new OrchestratorError("orchestrator_refused", "not_found")), ...(typeof p === "function" ? { caps: p } : p) };
  _resetIntelCenter();
};

const STATE_OF: Record<string, IcBrainState> = {
  orchestrator_unauthorized: "unauthorized", orchestrator_timeout: "timeout", orchestrator_unavailable: "offline", orchestrator_configuration_invalid: "invalid",
};
const brainOf = (state: IcBrainState, caps?: Capabilities): IcBrain => ({
  state, version: caps?.version || null, model: caps?.model ?? null, modes: caps?.modes ?? [], active: caps?.active ?? 0, queued: caps?.queued ?? 0,
  checkedAt: Date.now(), tokens24h: caps?.tokens24h ?? null, dailyTokens: caps?.dailyTokens ?? null, memory: caps?.memory === true,
});
const OFF = { state: "offline" } as const;

const str = (v: unknown, max = 80) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function parseBench(b: Record<string, unknown>): IcBenchGroup[] {
  const groups = Array.isArray(b.groups) ? b.groups : [];
  return groups.flatMap((g): IcBenchGroup[] => {
    if (!g || typeof g !== "object") return [];
    const r = g as Record<string, unknown>;
    const suite = str(r.suite), runs = num(r.runs);
    if (!suite || runs === null) return [];
    const rate = num(r.exact_rate);
    return [{ suite, model: str(r.model) ?? "-", method: str(r.method) ?? "-", level: str(r.level) ?? "-", runs, succeeded: num(r.succeeded) ?? 0,
      exactRate: rate !== null && rate >= 0 && rate <= 1 ? rate : null, medianSeconds: num(r.median_seconds), last: str(r.last, 40) }];
  }).sort((a, b) => (b.last ?? "").localeCompare(a.last ?? "")).slice(0, 60);
}
export function parseProcedures(b: Record<string, unknown>): IcProcedure[] {
  const rows = Array.isArray(b.procedures) ? b.procedures : [];
  return rows.flatMap((p): IcProcedure[] => {
    if (!p || typeof p !== "object") return [];
    const r = p as Record<string, unknown>;
    const slug = str(r.slug), version = num(r.version), status = r.status;
    if (!slug || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) || version === null || !Number.isInteger(version) || version < 1 || (status !== "proposed" && status !== "active" && status !== "retired")) return [];
    return [{ slug, version, stage: str(r.stage, 24) ?? "any", title: str(r.title, 160) ?? slug, body: str(r.body, 1200) ?? "", status, updated: str(r.updated, 40) }];
  });
}
export function parseMethods(b: Record<string, unknown>): IcMethod[] {
  const methods = b.methods && typeof b.methods === "object" && !Array.isArray(b.methods) ? b.methods as Record<string, unknown> : {};
  return Object.entries(methods).flatMap(([method, m]): IcMethod[] => {
    if (!m || typeof m !== "object") return [];
    const r = m as Record<string, unknown>;
    const missions = num(r.missions);
    return missions === null ? [] : [{ method: method.slice(0, 80), missions, successRate: num(r.success_rate), meanSeconds: num(r.mean_seconds), meanCalls: num(r.mean_calls) }];
  }).slice(0, 40);
}

async function section<T>(config: OrchestratorConfig, path: string, parse: (b: Record<string, unknown>) => T[]): Promise<IcSection<T>> {
  try { return { state: "ok", rows: parse(await probe.get(config, path)) }; } catch (e) {
    if (e instanceof OrchestratorError && e.detail === "memory_not_enabled") return { state: "not_enabled" };
    if (e instanceof OrchestratorError && (e.code === "orchestrator_unavailable" || e.code === "orchestrator_timeout")) return OFF;
    return { state: "unavailable" };
  }
}

async function readAll(env: Record<string, string | undefined>): Promise<Omit<IcView, "criteria" | "models">> {
  let config: OrchestratorConfig | null;
  try { config = readOrchestratorConfig(env); } catch { return { brain: brainOf("invalid"), bench: OFF, procedures: OFF, experiences: OFF }; }
  if (!config) return { brain: brainOf("not_configured"), bench: OFF, procedures: OFF, experiences: OFF };
  let brain: IcBrain;
  try {
    const caps = await probe.caps(config);
    brain = brainOf(caps.active > 0 || caps.queued > 0 ? "busy" : "ready", caps);
  } catch (e) {
    return { brain: brainOf((e instanceof OrchestratorError && STATE_OF[e.code]) || "failed"), bench: OFF, procedures: OFF, experiences: OFF };
  }
  const memoryOff = { state: "not_enabled" } as const;
  const [bench, procedures, experiences] = await Promise.all([
    section(config, "/v1/bench/summary", parseBench),
    brain.memory ? section(config, "/v1/memory/procedures", parseProcedures) : Promise.resolve(memoryOff),
    brain.memory ? section(config, "/v1/memory/summary", parseMethods) : Promise.resolve(memoryOff),
  ]);
  return { brain, bench, procedures, experiences };
}

/** Read at most every 15 s (several open screens share one round of calls). */
async function readCached(env: Record<string, string | undefined>) {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.view;
  pending ??= readAll(env).then((view) => { cached = { at: Date.now(), view }; return view; }).finally(() => { pending = null; });
  return pending;
}

export async function intelligenceView(env: Record<string, string | undefined>): Promise<IcView> {
  const none = Object.fromEntries(IC_CRITERIA.map((c) => [c, null])) as Record<IcCriterion, null>;
  const read = await readCached(env);
  return { ...read, criteria: IC_CRITERIA, models: IC_MODELS.map((m) => ({ ...m, scores: { ...none } })) };
}

/** The owner's decision on an L2 procedure, sent to the central server (which retires the slug's other active version). */
export async function decideProcedure(env: Record<string, string | undefined>, slug: string, version: number, decision: "activate" | "retire"): Promise<void> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) || !Number.isInteger(version) || version < 1 || version > 999_999) fail(400, "This procedure does not exist.");
  let config: OrchestratorConfig | null = null;
  try { config = readOrchestratorConfig(env); } catch { /* reported below */ }
  if (!config) fail(409, "Sklubot is not connected to the central brain.");
  try { await probe.post(config!, `/v1/memory/procedures/${slug}/${version}/${decision}`); } catch (e) {
    if (e instanceof OrchestratorError && e.detail === "not_found") fail(404, "This procedure does not exist.");
    if (e instanceof OrchestratorError && e.detail === "memory_not_enabled") fail(409, "The central brain has not enabled its memory for Sklubot.");
    fail(502, "The central brain did not take the decision. Try again in a moment.");
  } finally { _resetIntelCenter(); }
}

/** GET /api/intelligence-center and POST …/procedures/:slug/:version: owner and operators only (403 for anyone else). */
export function registerIntelligenceRoutes<E extends { Variables: { user: { id: string } } }>(api: Hono<E>, environment: () => Record<string, string | undefined> = () => process.env) {
  const guard = (id: string) => { if (!isOperator(id)) fail(403, "The Intelligence Center is for the owner of this server."); };
  api.get("/intelligence-center", async (c) => {
    guard(c.get("user").id);
    return c.json(await intelligenceView(environment()));
  });
  api.post("/intelligence-center/procedures/:slug/:version", async (c) => {
    guard(c.get("user").id);
    const decision = (await body(c)).decision;
    if (decision !== "activate" && decision !== "retire") fail(400, "Choose activate or retire.");
    await decideProcedure(environment(), c.req.param("slug"), Number(c.req.param("version")), decision as "activate" | "retire");
    return c.json({ ok: true });
  });
}
