import { randomUUID } from "node:crypto";
import type { Block, LlmProvider, TurnResult } from "../llm/types.js";
import { EvaluationStop, type EvaluationTransport } from "./agent.js";

/** Pure selection check: preserve the resolver's account gates, reject its normal fallback behavior. */
export function exactSelection(ref: string, resolved: { provider: LlmProvider; model: string }) {
  const split = ref.indexOf(":");
  if (split <= 0 || !ref.slice(split + 1) || /^(demo|group|orfree):/.test(ref)) throw new Error("Use an explicit, non-routing provider:model reference.");
  // The account's Mon service slot is internally named up-<id>.
  const sameProvider = resolved.provider.id === ref.slice(0, split) || (ref.startsWith("monservice:") && resolved.provider.id.startsWith("up-"));
  if (!sameProvider || resolved.model !== ref.slice(split + 1) || !resolved.provider.available() || !resolved.provider.models.includes(resolved.model)) {
    throw new Error("The requested model is not configured for this account; evaluation never falls back.");
  }
  return resolved;
}

export function apiTransport(ref: string, resolved: { provider: LlmProvider; model: string },
  account?: (result: TurnResult) => { usd: number; source: "reported" | "calculated" } | null): EvaluationTransport {
  const { provider, model } = exactSelection(ref, resolved);
  return {
    ref, kind: "api", outputTokenLimit: true,
    async complete(request) {
      request.signal.throwIfAborted();
      const result = await provider.runTurn({ ...request, model, webSearch: false, freeRelay: false, singleAttempt: true });
      // Meter the completed call even if an upstream alias/substitution invalidates the benchmark.
      const reported = result.usage?.costUsd;
      const cost = account ? account(result) : typeof reported === "number" && Number.isFinite(reported) && reported >= 0
        ? { usd: reported, source: "reported" as const } : null;
      return { ...result, usage: result.usage.unavailable ? null : result.usage, cost };
    },
  };
}

const JSON_ACTIONS = '\nReturn JSON only, exactly one of {"calls":[{"name":"tool name","input":{}}]} or {"final":"your final report"}. ' +
  "The supplied tools are a JSON action protocol; do not use any CLI, shell, browser or native tools. At most 20 calls per response.";

/** Codex / Claude Code use the production stateless, no-native-tools side-request transport. */
export function subscriptionTransport(ref: string,
  ask: (system: string, prompt: string, signal: AbortSignal) => Promise<string>): EvaluationTransport {
  if (!/^(codex|claude-code):[^\s:][^\s]*$/.test(ref)) throw new Error("Invalid subscription model reference.");
  return {
    ref, kind: "subscription", outputTokenLimit: false,
    async complete(request) {
      request.signal.throwIfAborted();
      const answer = await ask(request.system + JSON_ACTIONS, JSON.stringify({ tools: request.tools, messages: request.messages }), request.signal);
      request.signal.throwIfAborted();
      if (answer.length > 64_000) throw new EvaluationStop("response_limit", "CLI response too large.");
      let value;
      try { value = JSON.parse(answer); } catch { throw new EvaluationStop("invalid_action", "CLI response was not a JSON action."); }
      if (!value || Array.isArray(value) || typeof value !== "object") throw new EvaluationStop("invalid_action", "Invalid CLI action.");
      let content: Block[];
      if (Object.keys(value).length === 1 && typeof value.final === "string" && value.final.trim()) {
        content = [{ type: "text", text: value.final }];
      } else if (Object.keys(value).length === 1 && Array.isArray(value.calls) && value.calls.length > 0 && value.calls.length <= 20) {
        content = value.calls.map((c: unknown) => {
          if (!c || typeof c !== "object" || Array.isArray(c)) throw new EvaluationStop("invalid_action", "Invalid tool action.");
          const item = c as Record<string, unknown>;
          if (Object.keys(item).sort().join() !== "input,name" || typeof item.name !== "string" || !item.name ||
            !item.input || typeof item.input !== "object" || Array.isArray(item.input)) throw new EvaluationStop("invalid_action", "Invalid tool action.");
          return { type: "tool_use", id: randomUUID(), name: item.name, input: item.input as Record<string, unknown> };
        });
      } else throw new EvaluationStop("invalid_action", "Choose tool calls or a final report, not both.");
      // The subscription helper provides no usage telemetry. Unknown must never be reported as free.
      return { content, stopReason: content[0].type === "tool_use" ? "tool_use" : "end", usage: null, cost: null, model: ref.slice(ref.indexOf(":") + 1) };
    },
  };
}
