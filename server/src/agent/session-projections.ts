import type { ChatMessage } from "../llm/types.js";
import { clip } from "../store.js";

/**
 * Read-only projections over a stored conversation (first step toward a durable event log,
 * DeepSeek Harness style: the log is the source, every view is a projection). Pure functions
 * over the messages Sklubot already stores — no storage change: transcript lines for a fresh
 * session (session-rebuild.ts), turn boundaries and fork points, and the tool-call timeline.
 * Nothing here writes or rewrites history.
 */
export interface ProjectedLine {
  who: string;
  text: string;
}

/** One line per stored message: who spoke, and the gist of what they said (tools shown by name). */
export function linesFromMessages(messages: ChatMessage[]): ProjectedLine[] {
  const out: ProjectedLine[] = [];
  for (const m of messages) {
    const text = m.content.map((b) => {
      if (b.type === "text") return b.text;
      if (b.type === "tool_use") return `[tool ${b.name}]`;
      if (b.type === "tool_result") return b.content.map((x) => (x.type === "text" ? x.text : "[image]")).join("\n");
      if (b.type === "image") return "[image]";
      return "";
    }).filter(Boolean).join("\n\n").trim();
    if (text) out.push({ who: m.role === "user" ? "User" : "You", text: text.replace(/\s+/g, " ").trim() });
  }
  return out;
}

/**
 * The transcript a brand-new session starts from: the newest lines within the budgets, oldest
 * first, each clipped — the same newest-first fill session-rebuild.ts has always used.
 */
export function projectTranscript(
  lines: ProjectedLine[],
  opts: { maxMessages?: number; maxCharsPerLine?: number; maxChars?: number } = {},
): string[] {
  const maxMessages = opts.maxMessages ?? 30;
  const maxCharsPerLine = opts.maxCharsPerLine ?? 1500;
  const maxChars = opts.maxChars ?? 12_000;
  const kept: string[] = [];
  let size = 0;
  let count = 0;
  for (const l of [...lines].reverse()) {
    if (count >= maxMessages) break;
    const line = `${l.who}: ${clip(l.text, maxCharsPerLine)}`;
    if (size + line.length > maxChars) break;
    kept.unshift(line);
    size += line.length + 1;
    count++;
  }
  return kept;
}

/** Indices where a turn begins: every user message (a turn is a user message and what follows it). */
export function turnBoundaries(messages: ChatMessage[]): number[] {
  const out: number[] = [];
  messages.forEach((m, i) => { if (m.role === "user") out.push(i); });
  return out;
}

/** The tail of the conversation holding the last `keepTurns` turns, from its first turn boundary. */
export function forkAtTurn(messages: ChatMessage[], keepTurns: number): ChatMessage[] {
  if (keepTurns <= 0) return [];
  const b = turnBoundaries(messages);
  if (keepTurns >= b.length) return [...messages];
  return messages.slice(b[b.length - keepTurns]);
}

/** Every tool call in order, as (call id, tool name) — the shape of the turn's work. */
export function toolTimeline(messages: ChatMessage[]): { id: string; tool: string }[] {
  const out: { id: string; tool: string }[] = [];
  for (const m of messages) for (const blk of m.content) {
    if (blk.type === "tool_use") out.push({ id: blk.id, tool: blk.name });
  }
  return out;
}
