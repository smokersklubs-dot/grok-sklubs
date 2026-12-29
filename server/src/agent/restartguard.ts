import { tr } from "../i18n.js";
import { q } from "../db.js";
import type { Block, ToolResultBlock, ToolUseBlock } from "../llm/index.js";
import { pushLater } from "../push.js";
import { runs } from "../routines.js";
import { activeTurns, approvals, audit, botQueue, bots, clip, history, laneDbKey, laneKey, now, paused, rows, turnKey, users, type BotRecord, type QueuedWork } from "../store.js";
import { external } from "./authorize.js";
import { noteOutcome } from "./executions.js";
import { gt } from "./guardtext.js";
import { forgetPagesFor } from "./navigation.js";
import { rowThread } from "./lanes.js";
import type { PausedTurn, Turn } from "./loop.js";
import { pausedRoutineRun, parkedRoutineResume } from "./routine-approval-state.js";
import { emit } from "../bus.js";
import type { Trigger } from "./turn-request.js";

/**
 * L18 — after a restart, a turn that was in the middle of an action with no reservation of its own is not replayed
 * blindly. Actions that reach outside Ollobu through an app already get a reservation (executions.ts: cut off, they
 * become "uncertain" with a card and are never replayed). What had no such protection: acting on a screen (a click that
 * buys or publishes, typing into a form, a key press, a browser dialog), a command, a message sent to another bot or a
 * group. Once a turn starts one of those, a marker is on disk until the bot's next turn starts (the action may have gone
 * through even when the restart came a few steps later); a restart that finds one does not put the turn back in the queue:
 * the chat says which action was cut off, with "Continue", and the continuation tells the bot to check before redoing
 * anything. A routine run cut off that way is recorded as an error ("not replayed"), and the scheduler does not try it again either. Idea from the Timon / Superbot /
 * Rakazo audits (behaviour only, our own code).
 *
 * Graceful stop: on SIGTERM / SIGINT (index.ts), turns finish the step they are in and wait at the next step boundary
 * (safePoint), so most restarts find no marker at all and their turns pick up cleanly; the server waits at most
 * GRACEFUL_STOP_SEC (20 s) for that.
 */
q.run(`CREATE TABLE IF NOT EXISTS turn_unprotected (
  bot_id TEXT NOT NULL, call_id TEXT NOT NULL, tool TEXT NOT NULL, label TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bot_id, call_id))`);

/** Tools that change something outside the conversation without a reservation (see the module note). */
export const UNPROTECTED = new Set(["screen_click", "screen_type", "screen_key", "screen_drag", "element_click", "element_type", "element_select", "element_fill", "element_hover", "element_upload", "element_scroll", "element_drag", "element_right_click", "element_batch", "browser_signout", "browser_dialog", "shell_run", "bot_message", "room_post", "helper_message"]);

/** Whether this call, about to run, is one a restart must not replay blindly. Reserved calls are already protected. */
export function unprotected(turn: Pick<Turn, "builtin" | "remote">, call: Pick<ToolUseBlock, "name" | "input">, reserved: boolean): boolean {
  return !reserved && UNPROTECTED.has(call.name) && !external(turn, call.name, call.input);
}

/** Before an allowed call runs: marks it on disk when it is unprotected. */
export function beginUnprotected(turn: Turn, call: ToolUseBlock, reserved: boolean, label: string) {
  if (!unprotected(turn, call, reserved)) return;
  q.run("INSERT OR REPLACE INTO turn_unprotected (bot_id, call_id, tool, label, thread, started_at) VALUES (?, ?, ?, ?, ?, ?)", turn.bot.id, call.id, call.name, clip(label, 200), turn.thread ?? 0, now());
}

/** The call is over (done, failed or stopped): its marker stays for the rest of the turn, as finished. */
export function endUnprotected(botId: string, callId: string) {
  q.run("UPDATE turn_unprotected SET done = 1 WHERE bot_id = ? AND call_id = ?", botId, callId);
}

/** A new turn of this bot starts: the markers of its previous turn are history. */
// Lanes (lanes.ts): a bot may run a turn per thread at once, so a turn clears only its own thread's markers.
export function clearUnprotected(botId: string) { const [id, t] = turnKey(botId).split("~"); q.run("DELETE FROM turn_unprotected WHERE bot_id = ? AND thread = ?", id, Number(t) || 0); }

/** The unprotected actions of a lane's current turn ("bot~thread"; a bare bot id: the whole bot), oldest first (`done`: it had finished). */
export const unprotectedOf = (botId: string) => {
  const [id, t] = botId.split("~");
  return t === undefined ? q.all<{ tool: string; label: string; thread: number; done: number }>("SELECT tool, label, thread, done FROM turn_unprotected WHERE bot_id = ? ORDER BY started_at, rowid", id)
    : q.all<{ tool: string; label: string; thread: number; done: number }>("SELECT tool, label, thread, done FROM turn_unprotected WHERE bot_id = ? AND thread = ? ORDER BY started_at, rowid", id, Number(t) || 0);
};

/** What "Continue" tells the bot after such a restart (loop.ts continueAfterStepLimit, reason "restart"). */
export const RESTART_CHECK_TEXT = "Your last turn was cut off by a server restart in the middle of an action (a click, typing, a command or a message), and the user pressed Continue. That action may or may not have gone through. A command may still be running on the computer: look for it before starting it again. Before redoing anything, check the current state — the screen, the page, the app, what was sent — and never repeat what already went through. Then finish the work, or say plainly where things stand.";

/**
 * At start-up, for a bot whose turn the restart cut off: when it was in the middle of an unprotected action, the turn is
 * not replayed — the chat gets a notice with "Continue", the owner a push, a routine run is closed as an error — and true
 * is returned (the caller then drops the queued turn). Otherwise false: the usual recovery applies. `cut`: the action the
 * caller already knows was cut off, when no marker says so (settleCutApprovals).
 */
export function holdAfterRestart(bot: BotRecord | null | undefined, botId: string, row: QueuedWork | undefined, cut?: { tool: string; label: string; thread: number; done: number }): boolean {
  const marks = unprotectedOf(botId);
  if (!marks.length && cut) marks.push(cut);
  const [id, t] = botId.split("~");
  if (marks.length) forgetPagesFor(botId); // held for the owner: its navigation is not resumed on its own (navigation.ts)
  if (t === undefined) q.run("DELETE FROM turn_unprotected WHERE bot_id = ?", id); else q.run("DELETE FROM turn_unprotected WHERE bot_id = ? AND thread = ?", id, Number(t) || 0);
  if (!marks.length || !bot || bot.kind !== "agent") return false;
  // The action cut off in the middle if there is one, else the last one this turn had done.
  const m = marks.find((x) => !x.done) ?? marks[marks.length - 1];
  const loc = users.localeOf(bot.userId);
  const text = m.done
    ? gt(loc, "The server restarted during my work, after I had done “{action}”. I am not picking it up on my own, so nothing is done twice. Check where things stand, then press Continue: I will look at what is done before redoing anything.", { action: m.label })
    : m.tool === "shell_run" // a command goes on in the computer after the server is gone
    ? gt(loc, "The server restarted while I was doing “{action}”. That command may still be running on the computer. I am not starting it again on my own. Check it, then press Continue: I will look at what is done before redoing anything.", { action: m.label })
    : gt(loc, "The server restarted while I was doing “{action}”. I am not redoing it on my own: it may already have gone through. Check it, then press Continue: I will look at what is done before redoing anything.", { action: m.label });
  rows.append(bot, { kind: "notice", tone: "warn", text, action: { kind: "continue", status: "pending", reason: "restart" } }, m.thread);
  let trigger: Trigger | null = null;
  try { trigger = row ? (JSON.parse(row.trigger) as Trigger) : null; } catch { trigger = null; }
  const interrupted=trigger?.kind === "routine"?trigger.runId:trigger?parkedRoutineResume(bot,trigger)?.runId:undefined;
  if (interrupted) runs.finish(interrupted, "error", gt(loc, "Interrupted by a server restart during “{action}”: not replayed.", { action: m.label }), undefined, { leftToOwner: true });
  pushLater(bot.userId, { kind: "needs", title: bot.name, body: text, botId: bot.id });
  audit(bot.userId, "system", `${bot.name}: cut off by a restart during ${m.tool} (${m.label}) — not replayed, waiting for the owner`, bot.id);
  activeTurns.end(botId);
  return true;
}

/**
 * At start-up, before the usual recovery: the turns whose approval was answered and that were back at work when the server
 * stopped (their paused state is cleared only at the end of the batch, so nothing would ever pick them up again, and
 * every later message would wait behind a card that is already answered).
 *  - The answer was still in the queue: nothing to do here, it runs as usual (replayQueue).
 *  - The turn had come back but nothing had run: the same row goes back in the queue. The approval was not used yet, and it
 *    is single-use and bound to its exact action.
 *  - Anything may have run: it is not replayed. The calls left without a result are closed as unknown, the paused state is
 *    let go (the messages kept behind it run again), and the chat offers "Continue" (holdAfterRestart).
 * `left`: the queue rows of before the stop; a row settled here is taken out of it. `store`: writes the batch's results.
 */
export function settleCutApprovals(left: QueuedWork[], store: StoreBatch) {
  for (const { k } of q.all<{ k: string }>("SELECT bot_id AS k FROM paused UNION ALL SELECT lane AS k FROM lane_paused"))
    try { settleCutLane(k, left, store); } catch (err) { console.error(`[restart ${k}]`, err); } // one bad lane never keeps the others from starting
}
type StoreBatch = (bot: BotRecord, st: PausedTurn, content: Block[]) => void;
/** `k`: the lane as it is kept on disk ("bot" for the main chat, else "bot~thread"). */
function settleCutLane(k: string, left: QueuedWork[], store: StoreBatch) {
  const [id, t] = k.split("~"); const thread = Number(t) || 0; const lane = laneKey(id, thread);
  const bot = bots.byId(id);
  const st = paused.get<PausedTurn>(lane);
  const answered = st ? approvals.byId(st.approvalId) : null;
  if (!bot || !st || !answered || answered.status === "pending") return;
  const resumes = left.filter((r) => r.bot_id === id && rowThread(r) === thread && isResume(r));
  if (resumes.some((r) => r.status !== "running")) return;
  const mark = q.get<{ at: number; acted: number }>(t ? "SELECT started_at AS at, acted FROM lane_active_turns WHERE lane = ?" : "SELECT started_at AS at, acted FROM active_turns WHERE bot_id = ?", k);
  if (!mark && !answered.consumedAt && resumeKept(id, thread)) return; // never picked up: its row runs, or it waits elsewhere
  // Nothing would pick it up any more (an earlier restart dropped it): not redone on an old answer either, but offered.
  const began = !mark || !!answered.consumedAt || !!mark?.acted || unprotectedOf(lane).length > 0
    || !!q.get("SELECT 1 FROM executions WHERE bot_id = ? AND thread = ? AND started_at >= ?", id, thread, mark?.at ?? 0);
  const row = resumes[0];
  if (!began) {
    if (row) { botQueue.replace(row.id, JSON.parse(row.trigger)); row.status = "pending"; }
    return;
  }
  const loc = users.localeOf(bot.userId);
  const ran = q.get<{ label: string }>("SELECT label FROM executions WHERE approval_id = ?", answered.id)?.label; // says which action of the app
  let cut: { tool: string; label: string; thread: number; done: number } | undefined;
  const results = st.pending.map((call, i): ToolResultBlock => {
    const seq = st.stepSeq[call.id];
    const body = seq ? rows.get(id, st.generation, seq)?.body : undefined;
    const step = body?.kind === "step" ? body : null;
    const over = !!step && step.status !== "running" && step.status !== "waiting";
    if (!over && step) rows.rewrite(bot, st.generation, seq, { ...step, status: "error", summary: tr(loc, cut && !cut.done ? "did not finish" : "outcome unknown") });
    if (!cut || cut.done) cut = { tool: call.name, label: (i === 0 && ran) || step?.label || call.name, thread, done: over ? 1 : 0 };
    return { type: "tool_result", toolUseId: call.id, isError: true, content: [{ type: "text", text: over
      ? `This call was over (${step.status}${step.summary ? `: ${clip(step.summary, 200)}` : ""}) when the server restarted; its full result is lost. Do not make it again without checking the current state.`
      : "This call was interrupted by a server restart before it finished. Its result is unknown — check the current state before trying again." }] };
  });
  // Already written when the stop came between the results and the end of the batch.
  if (st.generation === bot.generation && history.load(id, st.generation, thread).at(-1)?.role === "assistant") store(bot, st, [...st.results, ...results]);
  const interruptedRoutine=pausedRoutineRun(bot,st);
  paused.clear(lane);
  if(interruptedRoutine){runs.finish(interruptedRoutine,"error",gt(loc,"Interrupted by a server restart during “{action}”: not replayed.",{action:ran??"approval"}),undefined,{onlyRunning:true,leftToOwner:true});emit(bot.userId,{type:"routines",botId:bot.id});}
  if (row) { botQueue.done(row.id); left.splice(left.indexOf(row), 1); }
  if (answered.consumedAt) noteUnknown(bot, answered);
  holdAfterRestart(bot, lane, row, cut);
}
/** Whether the turn's return is still kept somewhere: in the bot's queue, or set aside on the card of a usage cap (usagecaps.ts). */
const resumeKept = (id: string, thread: number): boolean =>
  q.all<QueuedWork>("SELECT id, bot_id, trigger, status FROM bot_queue WHERE bot_id = ? AND status != 'done'", id).some((r) => rowThread(r) === thread && isResume(r))
  || !!q.get("SELECT 1 FROM usage_cap_stops s, json_each(s.held) h WHERE s.status = 'pending' AND json_extract(h.value, '$.botId') = ? AND json_extract(h.value, '$.trigger.kind') = 'resume' AND COALESCE(json_extract(h.value, '$.trigger.thread'), 0) = ?", id, thread);
const isResume = (r: Pick<QueuedWork, "trigger">) => { try { return (JSON.parse(r.trigger) as Trigger).kind === "resume"; } catch { return false; } };
/** The card of an approval whose action was cut off says so, unless its outcome is already known. */
function noteUnknown(bot: BotRecord, a: { id: string; generation: number; seq: number }) {
  const body = rows.get(bot.id, a.generation, a.seq)?.body;
  if (body?.kind === "card" && body.card.type === "approval" && !body.card.outcome) noteOutcome(bot, a.id, "uncertain");
}

/** Markers no turn owns any more (their bot's turn was not cut off, or was handled): cleared after the recovery. */
export function clearUnprotectedMarkers() { q.run("DELETE FROM turn_unprotected"); }

// ── Graceful stop ──────────────────────────────────────────────────────────────────────────────────────────────────
let stopping = false;
const parked = new Set<string>();
export const gracefulStopping = () => stopping;

/** A turn at a step boundary: during a graceful stop it waits here for good (the restart picks it up cleanly). */
export function safePoint(botId: string): Promise<void> | void {
  if (!stopping) return;
  parked.add(laneDbKey(botId));
  return new Promise<void>(() => { /* never resolves: the process is about to exit */ });
}

/**
 * Starts a graceful stop and waits until every running turn is parked at a step boundary (or has ended), at most
 * `timeoutMs`. Resolves with how many turns were still busy when it gave up (0: all clean).
 */
export async function gracefulStop(timeoutMs = Number(process.env.GRACEFUL_STOP_SEC ?? 20) * 1000, poll = 100): Promise<number> {
  stopping = true;
  const busy = () => activeTurns.leftover().filter((t) => !parked.has(t.bot_id)).length;
  const until = Date.now() + Math.max(0, timeoutMs);
  while (busy() > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, poll));
  return busy();
}

/** Tests only: back to normal. */
export function resetGracefulStop() { stopping = false; parked.clear(); }

// A process can die between showing a step and saving its outcome. Close only
// the old live indicator in that lane. This is not a tool result or a retry.
export function closeInterruptedSteps(bot: BotRecord, lane: string, thread: number) {
  const marker = q.get<{started_at:number}>(lane.includes("~")
    ? "SELECT started_at FROM lane_active_turns WHERE lane=?"
    : "SELECT started_at FROM active_turns WHERE bot_id=?", lane);
  if (!marker) return;
  const open = q.all<{seq:number}>(`SELECT seq FROM rows WHERE bot_id=? AND generation=? AND thread=? AND kind='step'
    AND created_at>=? AND json_extract(body,'$.status')='running'`, bot.id, bot.generation, thread, marker.started_at);
  for (const {seq} of open) {
    const body = rows.get(bot.id, bot.generation, seq)?.body;
    if (body?.kind === "step" && body.status === "running")
      rows.rewrite(bot, bot.generation, seq, {...body, status:"error", summary:tr(users.localeOf(bot.userId), "did not finish")});
  }
}

/**
 * Replies left "still writing" by a stop, of this restart or an older one: nothing is being written yet, so each is
 * closed with the words it has (the notice of the restart follows). Without an event: half a reply is not a new message
 * for a webhook or a phone; an open page reads it by its revision.
 */
export function closeCutReplies() {
  const open = q.all<{ bot_id: string; generation: number; seq: number; body: string }>(
    "SELECT bot_id, generation, seq, body FROM rows WHERE kind = 'message' AND body LIKE '%\"streaming\":true%'");
  for (const r of open) {
    const { streaming, ...body } = JSON.parse(r.body) as { streaming?: boolean };
    if (streaming) q.tx(() => {
      q.run("UPDATE bots SET rev = rev + 1 WHERE id = ?", r.bot_id);
      q.run("UPDATE rows SET body = ?, rev = (SELECT rev FROM bots WHERE id = ?) WHERE bot_id = ? AND generation = ? AND seq = ?", JSON.stringify(body), r.bot_id, r.bot_id, r.generation, r.seq);
    });
  }
}
