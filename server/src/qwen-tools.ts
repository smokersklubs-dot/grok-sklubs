import { randomUUID } from "node:crypto";
import { toolsForCall } from "./llm/toolsearch.js";
import { repairJson } from "./llm/jsonrepair.js";
import type { ChatMessage, ToolSpec, ToolUseBlock } from "./llm/types.js";

/**
 * Tool calling for the private Qwen over a text-only wire.
 *
 * The gateway (smokersklubs-dot/contabo, gateway/server.py) and the central orchestrator accept only
 * system/user/assistant text messages: no `tools` field, no `tool` role, and a streamed `tool_calls` delta is
 * refused as an invalid response (contabo-chat-stream.ts). Native OpenAI-style tool calling therefore cannot
 * reach the engine from this repository; it needs the gateway change described in docs/intelligence/QWEN-PRIVE.md.
 *
 * Until then the provider speaks the format these models were trained on (Qwen/DeepSeek/Kimi chat templates):
 * the offered tools are declared in the system prompt as JSON, the model ends its reply with
 * `<tool_call>{"name": "...", "arguments": {...}}</tool_call>` blocks, and this module turns them into the same
 * ToolUseBlocks every other provider returns. Nothing downstream changes: agent/loop.ts judges each call
 * (authorize.ts, approvals, plan mode), validates its arguments, runs it, and hands the result back as a
 * tool_result block, which qwen-private.ts flattens to a `<tool_response>` user message for the next call.
 *
 * Guard rails of the text protocol itself:
 * - a block is a call only when it closes the reply (nothing but whitespace or more blocks after it), its JSON
 *   parses (repairJson for the usual slips), the name is a plain identifier and `arguments` is an object.
 *   A quoted example followed by prose, or a block cut off by the output limit, stays plain text / is dropped,
 *   never executed;
 * - at most MAX_CALLS calls per reply, each block bounded in size;
 * - the streamed answer is filtered (ToolCallStreamFilter) so the raw protocol never reaches the chat row:
 *   text before the first block streams as usual, the blocks themselves are withheld, and withheld text is
 *   only shown when it turns out not to be a call at all.
 * What this cannot do, by construction: force the model to call a tool, or guarantee well-formed JSON. A model
 * that ignores the protocol simply answers in text, exactly as before this module existed.
 */
export const TOOL_OPEN = "<tool_call>";
export const TOOL_CLOSE = "</tool_call>";
const MAX_CALLS = 8;
const MAX_BLOCK_CHARS = 65_536;

/** The tools offered to the model for this call: the same core set + tool_search catalog as OpenAI-compatible providers. */
export const offeredTools = (tools: ToolSpec[], messages: ChatMessage[]): ToolSpec[] => toolsForCall(tools, messages);

/**
 * The declaration appended to the system prompt, or "" when the turn has no tools. Deterministic for a given
 * tool list (toolsForCall sorts the catalog), so the engine's prompt cache can reuse it across calls.
 */
export function toolBrief(tools: ToolSpec[], messages: ChatMessage[]): string {
  const offered = offeredTools(tools, messages);
  if (!offered.length) return "";
  const decl = offered.map((t) => ({ name: t.name, description: t.description, parameters: t.inputSchema }));
  return [
    "",
    "# Tools",
    "You can use the tools declared below. To call one, end your reply with one or more blocks in exactly this form:",
    TOOL_OPEN,
    '{"name": "tool_name", "arguments": {"argument": "value"}}',
    TOOL_CLOSE,
    "Rules:",
    "- Inside a block: one JSON object only, with \"name\" (a declared tool) and \"arguments\" (an object matching its parameters schema). No Markdown fence, no comments.",
    "- Nothing after the last block. A short sentence before the first block is allowed; then stop and wait for the result, which arrives as a <tool_response> message. Never invent a tool result.",
    "- Call several tools in one reply (several blocks) only when they do not depend on each other's results.",
    "- When the tool you need is only named in tool_search's catalog, call tool_search first to load its full declaration, then call it on the next step.",
    "- If no tool is needed, answer in plain text and do not write a tool block.",
    `Declared tools (JSON): ${JSON.stringify(decl)}`,
  ].join("\n");
}

export interface ParsedAnswer { text: string; calls: ToolUseBlock[]; /** A tool block was present but not usable as a call (bad JSON, prose after it, cut off). */ sawBlock: boolean }

/**
 * Splits a finished answer into its text and its tool calls. Only trailing blocks count (see the header):
 * scanning from the end, each `</tool_call>` must close a block whose content is one JSON object naming a tool.
 * The first block that does not qualify stops the scan and everything from there on stays text.
 */
export function parseToolCalls(answer: string): ParsedAnswer {
  const calls: ToolUseBlock[] = [];
  let rest = answer;
  let sawBlock = answer.includes(TOOL_OPEN);
  for (;;) {
    const trimmed = rest.replace(/\s+$/, "");
    if (!trimmed.endsWith(TOOL_CLOSE) || calls.length >= MAX_CALLS) { rest = trimmed; break; }
    const open = trimmed.lastIndexOf(TOOL_OPEN);
    if (open < 0) { rest = trimmed; break; }
    const inner = trimmed.slice(open + TOOL_OPEN.length, trimmed.length - TOOL_CLOSE.length);
    const call = inner.length <= MAX_BLOCK_CHARS ? readCall(inner) : null;
    if (!call) { rest = trimmed; break; }
    calls.unshift(call);
    rest = trimmed.slice(0, open);
  }
  // A reply that is only calls (the usual case) has no text; a preamble stays, without its trailing blank lines.
  return { text: calls.length ? rest.replace(/\s+$/, "") : answer, calls, sawBlock };
}

function readCall(inner: string): ToolUseBlock | null {
  let obj: Record<string, unknown> | null = null;
  try {
    const v: unknown = JSON.parse(inner.trim());
    if (v && typeof v === "object" && !Array.isArray(v)) obj = v as Record<string, unknown>;
  } catch { obj = repairJson(inner); }
  if (!obj) return null;
  const name = obj.name;
  if (typeof name !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(name)) return null;
  let input: unknown = obj.arguments ?? obj.parameters ?? obj.input ?? {};
  if (typeof input === "string") { // some models quote the arguments object
    try { input = JSON.parse(input); } catch { input = repairJson(input as string); }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  return { type: "tool_use", id: `qwen-${randomUUID()}`, name, input: input as Record<string, unknown> };
}

/**
 * Withholds a possible tool block from the streamed answer. `push` returns the text that is safe to show now:
 * everything up to the first `<tool_call>`, minus a tail that could still grow into the marker. `held` is what
 * was withheld; the caller shows it only when the finished answer held no usable call and was not cut off.
 */
export class ToolCallStreamFilter {
  private buffer = "";
  private blocked = false;
  push(delta: string): string {
    if (this.blocked) { this.buffer += delta; return ""; }
    this.buffer += delta;
    const at = this.buffer.indexOf(TOOL_OPEN);
    if (at >= 0) {
      this.blocked = true;
      const safe = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at);
      return safe;
    }
    // Keep the longest suffix that is a prefix of the marker: it may complete on the next delta.
    let keep = 0;
    for (let n = Math.min(TOOL_OPEN.length - 1, this.buffer.length); n > 0; n--) {
      if (TOOL_OPEN.startsWith(this.buffer.slice(-n))) { keep = n; break; }
    }
    const safe = this.buffer.slice(0, this.buffer.length - keep);
    this.buffer = this.buffer.slice(this.buffer.length - keep);
    return safe;
  }
  /** What was withheld from the stream (a tool block, or a marker prefix at the very end). */
  get held(): string { return this.buffer; }
}
