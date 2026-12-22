import { createHash } from "node:crypto";
import { ConnectorOutcomeUnknown } from "../connector-structured-result.js";
import { outcomeUnknown, type ExecutionRecord } from "./executions.js";
import { db, q } from "../db.js";
import type { ToolUseBlock } from "../llm/index.js";
import { approvals, rows } from "../store.js";
import type { ToolOutput } from "./tools.js";

/**
 * Méthode d'agent, en dur (20/12) — « ne jamais agir deux fois sur le même élément » for what leaves the account.
 * Every outward send (e-mail, SMS, WhatsApp, Slack post) is fingerprinted: the tool, its recipients and its words,
 * normalised. The same message to the same recipients, already sent by this account in the last 30 days, is refused
 * by the engine before the tool runs — whatever the model decided, in a routine, a retry or a new conversation.
 * Two things let the same words go again (audit 21/12: a weekly reminder left once, then nothing for a month):
 *  - a later due time of a routine: a copy sent before that due time does not count. Its new tries, its continuations
 *    and what it left behind after a restart keep the same due time, so each due time sends it once;
 *  - the owner's yes on a card that says it already went, and when (authorize.ts resendGate): one more copy.
 * Reserve before dispatch across bots and processes. Known failures release it. An ambiguous outcome or a crash
 * keeps it reserved until the owner uses the existing, action-bound Retry grant for that exact execution.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS sent_guard (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, bot_id TEXT NOT NULL, fp TEXT NOT NULL, tool TEXT NOT NULL, recipient TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS sent_guard_user_fp ON sent_guard (user_id, fp);
  CREATE TABLE IF NOT EXISTS send_reservations (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fp TEXT NOT NULL, execution_id TEXT NOT NULL, PRIMARY KEY (user_id, fp)
  );
`);

export const SEND_WINDOW_MS = 30 * 24 * 3600 * 1000;
/** Outward tools, by their remote name (connectors) or built-in name, with the fields that say who and what. */
const OUTBOUND: Record<string, { who: string[]; what: string[]; phone?: boolean }> = {
  mail_send: { who: ["to", "cc", "bcc", "reply_to_id"], what: ["subject", "body"] },
  mail_reply: { who: ["to", "cc", "bcc", "thread_id", "threadId", "message_id", "messageId"], what: ["body"] },
  bot_email_send: { who: ["to", "reply_to_id"], what: ["subject", "body"] },
  sms_send: { who: ["to"], what: ["text"], phone: true },
  whatsapp_send: { who: ["to"], what: ["text", "body", "template"], phone: true },
  slack_post: { who: ["channel", "thread_ts"], what: ["text"] },
};

const norm = (v: unknown): string => (Array.isArray(v) ? v.map(norm).sort().join(",") : v == null ? "" : String(v)).toLowerCase().replace(/\s+/g, " ").trim();

/** `answers`: the send is a reply to one given message or thread. */
export interface SendKey { fp: string; tool: string; recipient: string; answers?: boolean }
const ANSWERED = ["reply_to_id", "thread_id", "threadId", "message_id", "messageId"];
/** The fingerprint of an outward send, or null when the call sends nothing outside or names no recipient. */
export function sendKey(call: ToolUseBlock, remoteName?: string): SendKey | null {
  const tool = remoteName ?? call.name;
  const spec = Object.hasOwn(OUTBOUND, tool) ? OUTBOUND[tool] : null;
  if (!spec) return null;
  const a = (call.input ?? {}) as Record<string, unknown>;
  const who = (v: unknown) => (spec.phone ? String(v ?? "").replace(/[^\d]/g, "") : norm(v));
  const recipient = spec.who.map((k) => {
    if (["to", "cc", "bcc"].includes(k) && !spec.phone && typeof a[k] === "string")
      return norm(a[k].split(/[,;]/).map((x) => x.trim()).filter(Boolean));
    return who(a[k]);
  }).filter(Boolean).join(" | ");
  if (!recipient) return null;
  const payload = spec.what.map((k) => norm(a[k]));
  if (tool === "mail_send" && Array.isArray(a.attachments) && a.attachments.length)
    payload.push(JSON.stringify(a.attachments.map(String).sort()));
  const what = payload.join("\n");
  const fp = createHash("sha256").update(`${tool}\n${recipient}\n${what}`).digest("hex");
  return { fp, tool, recipient: recipient.slice(0, 300), ...(spec.who.some((f) => ANSWERED.includes(f) && norm(a[f])) ? { answers: true } : {}) };
}

/** When this exact send already left the account within the window: its date. */
export function alreadySent(userId: string, k: SendKey, at = Date.now()): number | null {
  const row = q.get<{ at: number }>("SELECT at FROM sent_guard WHERE user_id = ? AND fp = ? AND at >= ? ORDER BY at DESC LIMIT 1", userId, k.fp, at - SEND_WINDOW_MS);
  return row?.at ?? null;
}

/**
 * The due time a routine's run answers to, or null (a run started by hand, or no routine at all). A new try carries no
 * due time of its own: it keeps the one of the run that failed, however many tries that took. A start put off to a later
 * hour (a heavy routine) carries none either: the due time claimed last is its own. A run started by an event (a call, a
 * mail, a watched page that changed, another routine) is never tried again: the event is its due time, each alert leaves.
 */
function dueTimeOf(spendKey: string | undefined): number | null {
  if (!spendKey?.startsWith("routine:")) return null;
  let run = q.get<{ rowid: number; routine_id: string; due_at: number | null; by_hand: number; last_slot: string | null; started_at: number; trigger: string; run_at: number | null }>(
    "SELECT t.rowid, t.routine_id, t.due_at, t.by_hand, r.last_slot, t.started_at, r.trigger, r.run_at FROM routine_run_track t JOIN routines r ON r.id = t.routine_id WHERE t.run_id = ?", spendKey.slice(8));
  if (run && !run.by_hand && run.trigger !== "cron") return run.trigger === "once" ? run.due_at ?? run.run_at : run.started_at;
  while (run && !run.by_hand && !run.due_at) {
    const before = q.get<{ rowid: number; due_at: number | null; by_hand: number; status: string }>(
      "SELECT t.rowid, t.due_at, t.by_hand, x.status FROM routine_run_track t JOIN routine_runs x ON x.id = t.run_id WHERE t.routine_id = ? AND t.rowid < ? ORDER BY t.rowid DESC LIMIT 1", run.routine_id, run.rowid);
    if (!before || ["done", "quiet", "skipped"].includes(before.status)) return Number(run.last_slot) || null;
    run = { ...run, ...before };
  }
  return run && !run.by_hand ? run.due_at : null;
}

/** A routine run the owner started with « Lancer maintenant »: they are there to answer, as in a chat (authorize.ts). */
export const startedByHand = (spendKey: string | undefined): boolean => !!spendKey?.startsWith("routine:")
  && !!q.get("SELECT 1 FROM routine_run_track WHERE run_id = ? AND by_hand = 1", spendKey.slice(8));

/** When this exact send already went and stands in the way of this one (its date), else null. The answer to one given
 * message is given once, whatever the due time: that message has not changed. */
function standingCopy(userId: string, k: SendKey, spendKey: string | undefined): number | null {
  const when = alreadySent(userId, k);
  if (when == null || k.answers) return when;
  const due = dueTimeOf(spendKey);
  return due != null && when < due ? null : when;
}
const held = (userId: string, k: SendKey) => !!q.get("SELECT 1 FROM send_reservations WHERE user_id = ? AND fp = ?", userId, k.fp);

/** For the card (authorize.ts): the copy that already went, or null. A send whose outcome is unknown is not offered:
 * no card reopens it. */
export function sentBefore(userId: string, call: ToolUseBlock, remoteName: string | undefined, spendKey: string | undefined): { at: number; to: string } | null {
  const k = sendKey(call, remoteName);
  const at = k && !held(userId, k) ? standingCopy(userId, k, spendKey) : null;
  return at == null ? null : { at, to: String(call.input.to ?? call.input.channel ?? "").replace(/\s+/g, " ").trim() || k!.recipient };
}

/** When this exact send last went, whether or not it stands in the way (authorize.ts keeps it on the card). */
export function lastCopy(userId: string, call: ToolUseBlock, remoteName: string | undefined): number | null {
  const k = sendKey(call, remoteName);
  return k && alreadySent(userId, k);
}

/** The owner said yes, for this very execution, on a card that named the copy sent at `when`. */
function toldAndAllowed(bot: Sender, executionId: string, when: number): boolean {
  const e = executionId ? q.get<{ approval_id: string | null }>("SELECT approval_id FROM executions WHERE id = ? AND bot_id = ? AND user_id = ? AND status = 'running' AND grant_by = 'approval'", executionId, bot.id, bot.userId) : null;
  const a = e?.approval_id ? approvals.byId(e.approval_id) : null;
  if (!a || a.botId !== bot.id || (a.status !== "allowed" && a.status !== "always")) return false;
  const body = rows.get(bot.id, a.generation, a.seq)?.body;
  return body?.kind === "card" && body.card.type === "approval" && body.card.approvalId === a.id && body.card.resend?.at === when;
}

export function recordSent(userId: string, botId: string, k: SendKey, at = Date.now()): void {
  q.run("INSERT INTO sent_guard (user_id, bot_id, fp, tool, recipient, at) VALUES (?, ?, ?, ?, ?, ?)", userId, botId, k.fp, k.tool, k.recipient, at);
  q.run("DELETE FROM sent_guard WHERE user_id = ? AND at < ?", userId, at - SEND_WINDOW_MS);
}

export const duplicateSendText = (k: SendKey, when: number) =>
  `Not sent: this exact message already went to ${k.recipient} on ${new Date(when).toISOString().slice(0, 10)}. The engine never sends the same message twice to the same recipient within 30 days. Check the thread's real state. Do not reword it to avoid this check. Another copy needs the user to ask for it in the conversation, then their yes on a card that says it already went.`;

/** An owner who checked the original provider can explicitly confirm success.
 * Move the pending entry into the usual 30-day history without storing a second
 * copy of the destination. Check/dismiss never silently unlock a retry. */
export function confirmReservedSend(e: ExecutionRecord) {
  if (e.status !== "uncertain") return;
  q.tx(() => {
    const held = q.get<{fp:string}>("DELETE FROM send_reservations WHERE user_id = ? AND execution_id = ? RETURNING fp", e.userId, e.id);
    if (held) recordSent(e.userId, e.botId, { fp: held.fp, tool: e.tool, recipient: "the approved recipient" });
  });
}

type Sender = { id: string; userId: string };

/** No transaction spans the network call. The PK closes the gap between the last read and dispatch,
 * even when a different server process picks up the other bot. A stale reservation never times out. */
function reserve(bot: Sender, k: SendKey, executionId: string, spendKey: string | undefined): ToolOutput | null {
  return q.tx(() => {
    // A held send (in progress, or outcome unknown) is settled below, before any earlier copy is looked at.
    const when = held(bot.userId, k) ? null : standingCopy(bot.userId, k, spendKey);
    if (when != null && !toldAndAllowed(bot, executionId, when)) return { content: duplicateSendText(k, when), isError: true, summary: "duplicate send refused" };
    const made = q.run("INSERT OR IGNORE INTO send_reservations(user_id, fp, execution_id) VALUES(?, ?, ?)", bot.userId, k.fp, executionId);
    if (made.changes) return null;
    // Only authorize.ts can consume such a grant. A retry of another action, even with the same
    // normalised fingerprint, cannot displace an in-flight call or an unrelated mailbox.
    if (executionId && q.run(`UPDATE send_reservations SET execution_id = ? WHERE user_id = ? AND fp = ?
      AND EXISTS (SELECT 1 FROM executions prev JOIN executions cur ON cur.id = ?
        WHERE prev.id = send_reservations.execution_id AND prev.status = 'uncertain'
        AND cur.grant_by = 'retry' AND cur.status = 'running' AND cur.action_hash = prev.action_hash
        AND cur.bot_id = ? AND prev.bot_id = cur.bot_id AND cur.user_id = ? AND prev.user_id = cur.user_id)`,
      executionId, bot.userId, k.fp, executionId, bot.id, bot.userId).changes) return null;
    return { content: "Not sent again. This send is in progress or its outcome is unknown. Check the original account before any retry. Do not change the message to bypass this check.", isError: true, summary: "send pending verification" };
  });
}

export async function onceOnly(bot: Sender, call: ToolUseBlock, remoteName: string | undefined, run: () => Promise<ToolOutput>, executionId = "", signal?: AbortSignal, spendKey?: string): Promise<ToolOutput> {
  const k = sendKey(call, remoteName);
  if (!k) return run();
  const blocked = reserve(bot, k, executionId, spendKey);
  if (blocked) return blocked;
  const release = () => q.run("DELETE FROM send_reservations WHERE user_id = ? AND fp = ? AND execution_id = ?", bot.userId, k.fp, executionId);
  let out: ToolOutput;
  try {
    out = await run();
    // A few built-ins translate network failures into text. Propagate the uncertainty to
    // runReserved so it uses the usual pending card and survives restart.
    if (out.isError && outcomeUnknown(String(out.content), !!signal?.aborted))
      throw new ConnectorOutcomeUnknown("Send outcome could not be verified");
  } catch (error) {
    if (!outcomeUnknown(error, !!signal?.aborted)) release();
    throw error;
  }
  if (out.isError || out.summary === "cancelled") {
    release();
    return { ...out, isError: true };
  }
  try {
    q.tx(() => {
      if (!release().changes) throw new Error("Send reservation missing");
      recordSent(bot.userId, bot.id, k);
    });
  } catch (error) {
    // The provider succeeded. A local recording failure is never a reason to dispatch again.
    throw new ConnectorOutcomeUnknown("Could not save confirmation of this send", error);
  }
  return out;
}
