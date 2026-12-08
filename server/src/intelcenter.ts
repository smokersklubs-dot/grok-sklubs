/**
 * Model Intelligence Center (first screen): what the central intelligence (Contabo orchestrator) offers right now, and
 * the model comparison grid. Sklubot builds the screen only; the intelligence, the benchmarks and the learning live on
 * the central server (docs/intelligence/CARTOGRAPHIE-AI-OS.md). Nothing is measured or scored here: a cell stays
 * "to evaluate" (score null) until the central benchmarks publish a result. Owner and operators only.
 *
 * The orchestrator is read through the same client and the same client key as the bots (contabo-orchestrator.ts
 * GET /v1/capabilities); the key never leaves the server.
 */
import type { Hono } from "hono";
import { isOperator } from "./hosted.js";
import { fail } from "./routeinput.js";
import { OrchestratorError, orchestratorCapabilities, readOrchestratorConfig, type Capabilities, type OrchestratorConfig } from "./contabo-orchestrator.js";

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
export interface IcBrain { state: IcBrainState; version: string | null; model: string | null; modes: string[]; active: number; queued: number; checkedAt: number }
export interface IcModelRow { id: string; name: string | null; main: boolean; scores: Record<IcCriterion, number | null> }
export interface IcView {
  brain: IcBrain;
  criteria: readonly IcCriterion[];
  models: IcModelRow[];
  /** Results published by the central benchmarks: none yet (the central server has no results API so far). */
  benchmarks: { published: false };
}

const CACHE_MS = 15_000;
let cached: IcBrain | null = null;
let pending: Promise<IcBrain> | null = null;
export const _resetIntelCenter = () => { cached = null; pending = null; };
let probe: (c: OrchestratorConfig) => Promise<Capabilities> = (c) => orchestratorCapabilities(c);
/** Tests: replace the call to the orchestrator. */
export const _setIntelProbe = (fn: typeof probe) => { probe = fn; _resetIntelCenter(); };

const brainOf = (state: IcBrainState, caps?: Capabilities): IcBrain => ({
  state, version: caps?.version || null, model: caps?.model ?? null, modes: caps?.modes ?? [],
  active: caps?.active ?? 0, queued: caps?.queued ?? 0, checkedAt: Date.now(),
});

const STATE_OF: Record<string, IcBrainState> = {
  orchestrator_unauthorized: "unauthorized", orchestrator_timeout: "timeout", orchestrator_unavailable: "offline", orchestrator_configuration_invalid: "invalid",
};

async function readBrain(env: Record<string, string | undefined>): Promise<IcBrain> {
  let config: OrchestratorConfig | null;
  try { config = readOrchestratorConfig(env); } catch { return brainOf("invalid"); }
  if (!config) return brainOf("not_configured");
  try {
    const caps = await probe(config);
    return brainOf(caps.active > 0 || caps.queued > 0 ? "busy" : "ready", caps);
  } catch (e) {
    return brainOf((e instanceof OrchestratorError && STATE_OF[e.message]) || "failed");
  }
}

/** The central intelligence's state, read at most every 15 s (several open screens share one call). */
export async function brainState(env: Record<string, string | undefined>): Promise<IcBrain> {
  if (cached && Date.now() - cached.checkedAt < CACHE_MS) return cached;
  pending ??= readBrain(env).then((b) => { cached = b; return b; }).finally(() => { pending = null; });
  return pending;
}

export async function intelligenceView(env: Record<string, string | undefined>): Promise<IcView> {
  const none = Object.fromEntries(IC_CRITERIA.map((c) => [c, null])) as Record<IcCriterion, null>;
  return {
    brain: await brainState(env),
    criteria: IC_CRITERIA,
    models: IC_MODELS.map((m) => ({ ...m, scores: { ...none } })),
    benchmarks: { published: false },
  };
}

/** GET /api/intelligence-center: owner and operators only (403 for anyone else). */
export function registerIntelligenceRoutes<E extends { Variables: { user: { id: string } } }>(api: Hono<E>, environment: () => Record<string, string | undefined> = () => process.env) {
  api.get("/intelligence-center", async (c) => {
    if (!isOperator(c.get("user").id)) fail(403, "The Intelligence Center is for the owner of this server.");
    return c.json(await intelligenceView(environment()));
  });
}
