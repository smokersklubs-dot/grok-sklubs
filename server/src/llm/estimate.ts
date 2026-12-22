import { toolsForCall } from "./toolsearch.js";
import type { Block, ChatMessage, ToolSpec, TurnRequest } from "./types.js";

/** A rough count of tokens (about 4 characters each; a picture ~1,600 tokens). */
export const CHARS_PER_TOKEN = 4;
export function estimateTokens(system: string, tools: ToolSpec[], messages: ChatMessage[]): number {
  let chars = system.length + JSON.stringify(tools).length;
  for (const m of messages) for (const b of m.content) chars += blockChars(b);
  return Math.ceil(chars / CHARS_PER_TOKEN);
}
export function blockChars(b: Block): number {
  if (b.type === "text") return b.text.length;
  if (b.type === "image") return 6400;
  if (b.type === "tool_use") return JSON.stringify(b.input).length + 40;
  if (b.type === "tool_result") return b.content.reduce((n, c) => n + (c.type === "text" ? c.text.length : 6400), 20);
  return 0; // provider-private reasoning: not resent as text
}

/** The same count for one request, with only the tool schemas a call really sends (toolsearch.ts). */
export const requestTokens = (req: Pick<TurnRequest, "system" | "tools" | "messages">): number =>
  estimateTokens(req.system, toolsForCall(req.tools, req.messages), req.messages);
