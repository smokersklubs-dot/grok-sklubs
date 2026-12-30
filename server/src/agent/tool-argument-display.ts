import { clip } from "../store.js";
import type { ToolUseBlock } from "../llm/index.js";
import { withoutQuote } from "./authorize.js";
import type { Verdict } from "./loop.js";

/** Long arguments are shortened in the transcript; the model's own copy is untouched. */
export function redact(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) out[k] = typeof v === "string" ? clip(v, 400) : v;
  return out;
}

export const cardDetail = (call: ToolUseBlock, verdict: Extract<Verdict, { kind: "ask" }>) => clip([describeArgs(withoutQuote(call.input)), verdict.note ?? ""].filter(Boolean).join("\n\n"), 9000); // 9000: a script card (relayguard.ts) shows 40 lines

export function describeArgs(input: Record<string, unknown>): string {
  const lines = Object.entries(input).filter(([, v]) => v === null || typeof v !== "object").slice(0, 6).map(([k, v]) => `${k}: ${clip(String(v), 160).replace(/[\r\n\u2028\u2029]+/g, "\n    ")}`); // a value's own lines are set back: none can pass for another argument
  return clip(lines.join("\n"), 1200);
}
