import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ContaboPilotError, readContaboPilotConfig, type PilotConfig } from "./contabo-pilot.js";
import { ChatInputError, chatContaboPilot, checkConversation, pilotModel } from "./contabo-chat.js";
import { isChatMode, streamTurn, type StreamEvent } from "./contabo-chat-stream.js";
import { chatPage } from "./contabo-chat-page.js";
import {
  PRIVATE_COMPANION_WORKSPACE, isOrchestratorMode, orchestratorCapabilities, orchestratorTurn, OrchestratorError, readOrchestratorConfig, type TurnEvent,
} from "./contabo-orchestrator.js";

/**
 * The private test conversation page with Qwen (contabo-chat.ts), for the operator of a private test instance only:
 * same switches as the qualification page (CONTABO_PILOT_ENABLED, CONTABO_PILOT_OPERATOR_ID, CONTABO_PILOT_TOKEN), and
 * mounted after the application's session, origin and suspension gates. Nothing is written to the database.
 * When CONTABO_ORCHESTRATOR_HOST is set, every turn goes through the central intelligence (contabo-orchestrator.ts):
 * same queue and engine as the other clients, modes WORK and WORK + code offered when the orchestrator allows them.
 */
type ChatEnv = { Variables: { user: { id: string } } };
type Environment = Record<string, string | undefined>;
class ChatRouteError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
const BASE = "/qualification/contabo/chat";
const MAX_BODY = 64 * 1024;
const INPUT_TIMEOUT_MS = 10_000;

function chatNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!value || /[^0-9]/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) throw new ContaboPilotError("pilot_configuration_invalid");
  return n;
}
/** The gateway settings, with the conversation's own deadline (the model may think for minutes on this CPU). */
export function chatConfig(env: Environment): { config: PilotConfig; maxTokens: number } {
  const base = readContaboPilotConfig(env);
  return {
    config: { ...base, timeoutMs: chatNumber(env.CONTABO_CHAT_TIMEOUT_MS, 900_000, 10_000, 900_000) },
    maxTokens: chatNumber(env.CONTABO_CHAT_MAX_TOKENS, 2048, 64, 2048),
  };
}

async function readJson(request: Request): Promise<unknown> {
  const media = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (media !== "application/json" || !request.body) throw new ChatInputError("invalid_conversation");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > MAX_BODY) throw new ChatInputError("conversation_too_long");
          chunks.push(part.value);
        }
      })(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ChatInputError("invalid_conversation")), INPUT_TIMEOUT_MS); }),
    ]);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch (error) {
    if (error instanceof ChatInputError) throw error;
    throw new ChatInputError("invalid_conversation");
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}

export function registerContaboChatRoutes<E extends ChatEnv>(api: Hono<E>, environment: () => Environment = () => process.env, serverOwner: () => string | null = () => null,
  methodFor: (query: string) => string = () => "") {
  let inFlight = false;
  const authorize = (c: Context<E>): Environment => {
    const env = environment();
    if (env.CONTABO_PILOT_ENABLED !== "1") throw new ChatRouteError("not_enabled", 404);
    const user = c.get("user");
    if (!user || typeof user.id !== "string") throw new ChatRouteError("sign_in_required", 401);
    const operator = env.CONTABO_PILOT_OPERATOR_ID;
    if (!operator || operator.length > 128 || operator.trim() !== operator) throw new ChatRouteError("operator_not_configured", 503);
    if (user.id !== (operator === "server-owner" ? serverOwner() : operator)) throw new ChatRouteError("operator_required", 403);
    c.header("Cache-Control", "no-store");
    return env;
  };
  const failure = (c: Context<E>, error: unknown) => {
    if (error instanceof OrchestratorError) {
      c.header("Cache-Control", "no-store");
      return c.json({ outcome: "failed", code: error.code, ...(error.detail ? { detail: error.detail } : {}) }, (error.status === 499 ? 400 : error.status) as ContentfulStatusCode);
    }
    const known = error instanceof ContaboPilotError || error instanceof ChatRouteError;
    const code = known ? error.code : error instanceof ChatInputError ? error.message : "pilot_unavailable";
    const status = (known ? error.status : error instanceof ChatInputError ? 400 : 503) as ContentfulStatusCode;
    c.header("Cache-Control", "no-store");
    if (status === 429) c.header("Retry-After", "5");
    return c.json({ outcome: "failed", code }, status);
  };

  api.get(BASE, (c) => {
    try {
      authorize(c);
      const nonce = randomBytes(16).toString("base64");
      c.header("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
      return c.html(chatPage(nonce));
    } catch (error) {
      const code = error instanceof ChatRouteError || error instanceof ContaboPilotError ? error.code : "pilot_unavailable";
      const status = (error instanceof ChatRouteError || error instanceof ContaboPilotError ? error.status : 503) as ContentfulStatusCode;
      c.header("Cache-Control", "no-store");
      return c.html(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Qwen — accès refusé</title><p>Page indisponible. Code : <code>${code}</code>.</p></html>`, status);
    }
  });

  api.get(BASE + "/state", async (c) => {
    try {
      const env = authorize(c);
      if (inFlight) return c.json({ state: "busy" });
      const central = readOrchestratorConfig(env);
      if (central) {
        try {
          const caps = await orchestratorCapabilities(central);
          return c.json({ state: caps.model ? "ready" : "unavailable", model: caps.model, modes: caps.modes, via: "orchestrator",
            version: caps.version, queued: caps.queued, active: caps.active });
        } catch (error) {
          return c.json({ state: "unavailable", code: error instanceof OrchestratorError ? error.code : "orchestrator_unavailable", via: "orchestrator" });
        }
      }
      const { config } = chatConfig(env);
      try { return c.json({ state: "ready", model: await pilotModel(config), modes: ["fast", "think", "deep"], via: "gateway" }); } catch (error) {
        const code = error instanceof ContaboPilotError ? error.code : "gateway_unavailable";
        return c.json({ state: code === "gateway_busy" ? "busy" : "unavailable", code });
      }
    } catch (error) { return failure(c, error); }
  });

  api.post(BASE + "/reply", async (c) => {
    let ownsSlot = false;
    try {
      const env = authorize(c);
      if (c.req.header("sec-fetch-site") === "cross-site") throw new ChatRouteError("cross_site_refused", 403);
      const turns = checkConversation(await readJson(c.req.raw));
      const instructions = methodFor(turns[turns.length - 1].content);
      if (inFlight) throw new ChatRouteError("chat_busy", 429);
      const central = readOrchestratorConfig(env);
      if (central) {
        inFlight = true;
        ownsSlot = true;
        return c.json({ outcome: "answered", ...(await orchestratorTurn(central, turns, "think", () => {}, c.req.raw.signal, { instructions, workspace: PRIVATE_COMPANION_WORKSPACE })) });
      }
      const { config, maxTokens } = chatConfig(env);
      inFlight = true;
      ownsSlot = true;
      return c.json({ outcome: "answered", ...(await chatContaboPilot(config, turns, maxTokens, c.req.raw.signal, instructions)) });
    } catch (error) { return failure(c, error); }
    finally { if (ownsSlot) inFlight = false; }
  });

  /** Streamed turn: body { messages, mode }. Events: phase, thinking, answer, then done (summary) or error (code). */
  api.post(BASE + "/stream", async (c) => {
    let body: unknown;
    let mode: unknown;
    let config: PilotConfig | undefined;
    let central: ReturnType<typeof readOrchestratorConfig> = null;
    let turns;
    try {
      const env = authorize(c);
      if (c.req.header("sec-fetch-site") === "cross-site") throw new ChatRouteError("cross_site_refused", 403);
      body = await readJson(c.req.raw);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new ChatInputError("invalid_conversation");
      const { mode: m, ...rest } = body as Record<string, unknown>;
      mode = m ?? "think";
      central = readOrchestratorConfig(env);
      if (central ? !isOrchestratorMode(mode) : !isChatMode(mode)) throw new ChatInputError("invalid_conversation");
      turns = checkConversation(rest);
      if (inFlight) throw new ChatRouteError("chat_busy", 429);
      if (!central) config = chatConfig(env).config;
    } catch (error) { return failure(c, error); }
    inFlight = true;
    const chosen = mode;
    const instructions = methodFor(turns[turns.length - 1].content);
    const controller = new AbortController();
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => controller.abort("cancelled"));
      let queue: Promise<void> = Promise.resolve();
      const send = (event: string, data: unknown) => {
        queue = queue.then(() => stream.writeSSE({ event, data: JSON.stringify(data) })).catch(() => { controller.abort("cancelled"); });
        return queue;
      };
      try {
        const summary = central
          ? await orchestratorTurn(central, turns, chosen as Parameters<typeof orchestratorTurn>[2], (e: TurnEvent) => {
            void send(e.type, e.type === "phase" ? { phase: e.phase, label: e.label } : e.type === "reset" ? {} : { text: e.text });
          }, controller.signal, { instructions, workspace: PRIVATE_COMPANION_WORKSPACE })
          : await streamTurn(config as PilotConfig, turns, chosen as Parameters<typeof streamTurn>[2], (e: StreamEvent) => {
            void send(e.type, e.type === "phase" ? { phase: e.phase } : { text: e.text });
          }, controller.signal, instructions);
        await send("done", { outcome: "answered", ...summary });
      } catch (error) {
        const code = error instanceof ContaboPilotError || error instanceof OrchestratorError ? error.code : "pilot_unavailable";
        const detail = error instanceof OrchestratorError ? error.detail : null;
        await send("error", { outcome: "failed", code, ...(detail ? { detail } : {}) });
      } finally {
        inFlight = false;
      }
    });
  });
}
