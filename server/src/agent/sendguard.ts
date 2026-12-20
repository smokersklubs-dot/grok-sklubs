import { createHash } from "node:crypto";
import { db, q } from "../db.js";
import type { ToolUseBlock } from "../llm/index.js";
import type { ToolOutput } from "./tools.js";

/**
 * Méthode d'agent, en dur (20/12) — « ne jamais agir deux fois sur le même élément » for what leaves the account.
 * Every outward send (e-mail, SMS, WhatsApp, Slack post) is fingerprinted: the tool, its recipients and its words,
 * normalised. The same message to the same recipients, already sent by this account in the last 30 days, is refused
 * by the engine before the tool runs — whatever the model decided, in a routine, a retry or a new conversation.
 * Only a successful send is recorded; a failed one can be tried again (the loop guard bounds that).
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS sent_guard (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, bot_id TEXT NOT NULL, fp TEXT NOT NULL, tool TEXT NOT NULL, recipient TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS sent_guard_user_fp ON sent_guard (user_id, fp);
`);

export const SEND_WINDOW_MS = 30 * 24 * 3600 * 1000;
/** Outward tools, by their remote name (connectors) or built-in name, with the fields that say who and what. */
const OUTBOUND: Record<string, { who: string[]; what: string[]; phone?: boolean }> = {
  mail_send: { who: ["to", "cc", "bcc"], what: ["subject", "body"] },
  mail_reply: { who: ["to", "cc", "bcc", "thread_id", "threadId", "message_id", "messageId"], what: ["body"] },
  bot_email_send: { who: ["to"], what: ["subject", "body"] },
  sms_send: { who: ["to"], what: ["text"], phone: true },
  whatsapp_send: { who: ["to"], what: ["text", "body", "template"], phone: true },
  slack_post: { who: ["channel"], what: ["text"] },
};

const norm = (v: unknown): string => (Array.isArray(v) ? v.map(norm).sort().join(",") : v == null ? "" : String(v)).toLowerCase().replace(/\s+/g, " ").trim();

export interface SendKey { fp: string; tool: string; recipient: string }
/** The fingerprint of an outward send, or null when the call sends nothing outside or names no recipient. */
export function sendKey(call: ToolUseBlock, remoteName?: string): SendKey | null {
  const tool = remoteName ?? call.name;
  const spec = OUTBOUND[tool];
  if (!spec) return null;
  const a = (call.input ?? {}) as Record<string, unknown>;
  const who = (v: unknown) => (spec.phone ? String(v ?? "").replace(/[^\d]/g, "") : norm(v));
  const recipient = spec.who.map((k) => who(a[k])).filter(Boolean).join(" | ");
  if (!recipient) return null;
  const what = spec.what.map((k) => norm(a[k])).join("\n");
  const fp = createHash("sha256").update(`${tool}\n${recipient}\n${what}`).digest("hex");
  return { fp, tool, recipient: recipient.slice(0, 300) };
}

/** When this exact send already left the account within the window: its date. */
export function alreadySent(userId: string, k: SendKey, at = Date.now()): number | null {
  const row = q.get<{ at: number }>("SELECT at FROM sent_guard WHERE user_id = ? AND fp = ? AND at >= ? ORDER BY at DESC LIMIT 1", userId, k.fp, at - SEND_WINDOW_MS);
  return row?.at ?? null;
}

export function recordSent(userId: string, botId: string, k: SendKey, at = Date.now()): void {
  q.run("INSERT INTO sent_guard (user_id, bot_id, fp, tool, recipient, at) VALUES (?, ?, ?, ?, ?, ?)", userId, botId, k.fp, k.tool, k.recipient, at);
  q.run("DELETE FROM sent_guard WHERE user_id = ? AND at < ?", userId, at - SEND_WINDOW_MS);
}

export const duplicateSendText = (k: SendKey, when: number) =>
  `Not sent: this exact message already went to ${k.recipient} on ${new Date(when).toISOString().slice(0, 10)}. The engine never sends the same message twice to the same recipient within 30 days. Check the thread's real state. If the user really wants a new message (a reminder, a follow-up), write it as such — different words; otherwise tell the user it was already sent.`;

/** Runs an outward tool only when this exact send has not already left the account; records it once it really went. */
export async function onceOnly(bot: { id: string; userId: string }, call: ToolUseBlock, remoteName: string | undefined, run: () => Promise<ToolOutput>): Promise<ToolOutput> {
  const k = sendKey(call, remoteName);
  if (!k) return run();
  const when = alreadySent(bot.userId, k);
  if (when) return { content: duplicateSendText(k, when), isError: true, summary: "duplicate send refused" };
  // Reserved before the send, in the same synchronous step as the check: two bots (or two turns) sending the same
  // message at the same moment cannot both pass. A send that failed or was cancelled gives its place back.
  const slot = Number(q.run("INSERT INTO sent_guard (user_id, bot_id, fp, tool, recipient, at) VALUES (?, ?, ?, ?, ?, ?)", bot.userId, bot.id, k.fp, k.tool, k.recipient, Date.now()).lastInsertRowid);
  let out: ToolOutput;
  try { out = await run(); } catch (err) { q.run("DELETE FROM sent_guard WHERE rowid = ?", slot); throw err; }
  if (out.isError || out.summary === "cancelled") q.run("DELETE FROM sent_guard WHERE rowid = ?", slot);
  else q.run("DELETE FROM sent_guard WHERE user_id = ? AND at < ?", bot.userId, Date.now() - SEND_WINDOW_MS);
  return out;
}
