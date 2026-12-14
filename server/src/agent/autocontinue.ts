import { createHash } from "node:crypto";
import { q } from "../db.js";

/**
 * L72 — automatic continuation, bounded by progress (backlog A-FAIRE L72; behaviour from the OMB and Hermes audits, our
 * own code).
 *
 * A turn stops at the step limit (and a subscription turn at its time limit) so a bot cannot run away. Before, only a
 * routine carried on, once; everything else waited for « Continuer », so a 3-hour task stopped at night until a click.
 * Now:
 * - « Continuer seul jusqu'au bout » under the notice (or a routine / background task) grants up to N automatic
 *   continuations for that conversation (AUTO_DEFAULT; a routine or task gets AUTO_UNATTENDED by itself);
 * - each continuation requires at least two distinct successful substantive tool calls and at least one new call
 *   identity across the current grant, with no loop-guard stop. This is a conservative progress signal, not proof of
 *   deliverable quality. Repeating earlier stretches in a different order does not renew the allowance.
 *   No progress, or none left: the usual notice with « Continuer » — never a silent stop, never an endless run.
 * The grant lives on disk (auto_continue), so it survives a restart, and ends when the conversation's work ends.
 */
q.run("CREATE TABLE IF NOT EXISTS auto_continue (bot_id TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0, remaining INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, last_mark TEXT NOT NULL DEFAULT '', granted_at INTEGER NOT NULL, PRIMARY KEY (bot_id, thread))");

export const AUTO_DEFAULT = 5;
export const AUTO_UNATTENDED = 3;
export const AUTO_MAX = 10;

/** « Continuer seul »: up to `n` automatic continuations for this conversation (replaces an earlier grant). */
export function grantAuto(botId: string, thread: number, n = AUTO_DEFAULT): void {
  const left = Math.max(1, Math.min(AUTO_MAX, Math.floor(n)));
  q.run("INSERT INTO auto_continue (bot_id, thread, remaining, granted_at) VALUES (?, ?, ?, ?) ON CONFLICT(bot_id, thread) DO UPDATE SET remaining = excluded.remaining, used = 0, last_mark = '', granted_at = excluded.granted_at", botId, thread, left, Date.now());
}
/** A routine's or background task's turn: the unattended allowance, unless one is already running for it. */
export function ensureUnattended(botId: string, thread: number): void {
  if (!q.get("SELECT 1 FROM auto_continue WHERE bot_id = ? AND thread = ?", botId, thread)) grantAuto(botId, thread, AUTO_UNATTENDED);
}
export function endAuto(botId: string, thread: number): void { q.run("DELETE FROM auto_continue WHERE bot_id = ? AND thread = ?", botId, thread); }
export const autoLeft = (botId: string, thread: number) => q.get<{ remaining: number }>("SELECT remaining FROM auto_continue WHERE bot_id = ? AND thread = ?", botId, thread)?.remaining ?? 0;

/** What a turn did, for the progress test: successful substantive call identities and whether the guard stopped it. */
export interface Stretch { calls: Iterable<string>; loopStopped: boolean }

/** Only hashes, never raw arguments or outputs, are persisted in the existing last_mark column. */
const markOf = (calls: string[]) => createHash("sha256").update(calls.slice().sort().join("\n")).digest("hex").slice(0, 16);
const MAX_CALL_MARKS = 2048;
type Marks = { calls: string[]; legacy: string };
function readMarks(raw: string): Marks | null {
  if (!raw) return { calls: [], legacy: "" };
  if (/^[a-f0-9]{16}$/.test(raw)) return { calls: [], legacy: raw }; // previous release
  try {
    const v = JSON.parse(raw) as Marks;
    if (!Array.isArray(v.calls) || v.calls.length > MAX_CALL_MARKS || !v.calls.every(x => typeof x === "string" && /^[a-f0-9]{16}$/.test(x)) ||
        typeof v.legacy !== "string" || (v.legacy !== "" && !/^[a-f0-9]{16}$/.test(v.legacy))) return null;
    return v;
  } catch { return null; }
}

const bookkeeping = new Set(["progress_update", "goal_update", "goal_criteria", "task_update", "stay_quiet", "ask_user"]);
const observedCalls = new WeakMap<object, Set<string>>();
const callIdentity = (tool: string, args: Record<string, unknown>) => {
  // Object key order alone is not progress. JSON arrays retain their order.
  const sorted = JSON.stringify(args, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
  return tool + ":" + sorted;
};

/** Failed calls and status-only chatter cannot support automatic continuation. */
export function noteAutoObservation(turn: object, tool: string, args: Record<string, unknown>, failed: boolean): void {
  if (failed || bookkeeping.has(tool.toLowerCase())) return;
  const calls = observedCalls.get(turn) ?? new Set<string>();
  calls.add(callIdentity(tool, args));
  observedCalls.set(turn, calls);
}
export const autoObservations = (turn: object): Iterable<string> => observedCalls.get(turn) ?? [];

/**
 * At the step (or time) limit: whether to carry on by itself now. Uses one continuation when it does. `why` says, for the
 * notice, why not ("none": no grant or none left; "progress": the stretch made no progress).
 */
export function takeAuto(botId: string, thread: number, s: Stretch): { go: true; left: number; used: number } | { go: false; why: "none" | "progress" } {
  const row = q.get<{ remaining: number; used: number; last_mark: string }>("SELECT remaining, used, last_mark FROM auto_continue WHERE bot_id = ? AND thread = ?", botId, thread);
  if (!row || row.remaining <= 0) return { go: false, why: "none" };
  const calls = [...new Set(s.calls)];
  const previous = readMarks(row.last_mark);
  const seen = new Set(previous?.calls ?? []);
  const marks = calls.map(call => markOf([call]));
  const novel = marks.some(mark => !seen.has(mark));
  const next = new Set([...seen, ...marks]);
  if (s.loopStopped || calls.length < 2 || !previous || !novel || markOf(calls) === previous.legacy || next.size > MAX_CALL_MARKS) {
    endAuto(botId, thread); return { go: false, why: "progress" };
  }
  q.run("UPDATE auto_continue SET remaining = remaining - 1, used = used + 1, last_mark = ? WHERE bot_id = ? AND thread = ?", JSON.stringify({ calls: [...next], legacy: previous.legacy }), botId, thread);
  return { go: true, left: row.remaining - 1, used: row.used + 1 };
}

/** Turns that stopped at the step limit (their conversation's grant must outlive them). */
const atLimit = new WeakSet<object>();
export const markAtLimit = (turn: object) => { atLimit.add(turn); };
export const wasAtLimit = (turn: object) => atLimit.has(turn);

/**
 * L72 — the same automatic continuation after the TIME limit of a subscription turn (Claude Code, Codex:
 * ENGINE_TURN_TIMEOUT_MINUTES). The tool's own session is kept, so its work goes on where it stopped. A routine or a
 * helper's task gets the unattended allowance by itself, the owner's chat only after « Continuer seul jusqu'au bout »; the
 * progress test is the same, on the steps the chat shows for that turn (tool and arguments, as Turn.repeats has them for
 * an API turn). Returns the decision (a continuation is used when it says go).
 */
export function autoAfterTimeout(bot: { id: string; parentId: string | null }, unattended: boolean, thread: number, steps: { tool: string; args?: Record<string, unknown>; status?: string }[]): ReturnType<typeof takeAuto> {
  if (unattended || bot.parentId) ensureUnattended(bot.id, thread);
  return takeAuto(bot.id, thread, { calls: steps.filter(s => s.status === "done" && !bookkeeping.has(s.tool.toLowerCase())).map(s => callIdentity(s.tool, s.args ?? {})), loopStopped: false });
}
