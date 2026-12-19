import { q } from "../db.js";
import { bots, clip, rows, users, type BotRecord } from "../store.js";
import { gt } from "./guardtext.js";
import type { Trigger } from "./turn-request.js";
import { saysNothingNew } from "./routineframe.js"; import { stopReasonText, technicalLine } from "./stopreason.js";
import { stripLeakedReasoning } from "../llm/thinktags.js";
import { trackOf } from "../routineplus.js";
import { announceOfRun } from "../routineoptions.js"; import { noteRunResult, postedNowhere } from "../routinedelivery.js";

/**
 * Owner decision (22/11/2026): a routine runs in its OWN thread. When a routine run starts, one message is put in the
 * main chat — "Routine « X » : en cours…" — and the run works in the thread that hangs on it (its steps, its words, its
 * approvals); the main chat only shows that message, rewritten with the result when the run ends ("Routine « X » : …").
 * The thread can be opened like any other. Its continuations (step limit, a resumed approval, a stall) stay in the same
 * thread and update the same message.
 *
 * The thread is chosen when the run starts and written into its queue row, so a restart recovers the run in the same
 * thread. Nothing stored in an existing conversation is read differently: earlier routine runs stay where they are.
 */

/**
 * Right before a routine run starts: the message it hangs on goes into the main chat and the trigger gets that thread
 * (also in its queue row, so a restart keeps it). A trigger that already has a thread, or any other trigger, is returned
 * as it is.
 */
export function openRoutineThread(botId: string, trigger: Trigger, queueId?: number): Trigger {
  if (trigger.kind !== "routine" || trigger.thread || trigger.continuation) return trigger;
  const bot = bots.byId(botId);
  if (!bot || bot.kind !== "agent") return trigger;
  // L54: the owner chose « dans la discussion » for this routine: the run works in the main chat, as before (routineoptions.ts).
  if (trigger.runId && announceOfRun(trigger.runId) === "chat") return trigger;
  const loc = users.localeOf(bot.userId);
  const parent = rows.append(bot, { kind: "message", role: "assistant", text: gt(loc, "Routine “{name}”: running…", { name: trigger.name }), origin: { kind: "routine", id: trigger.runId ?? "", name: trigger.name } }, 0);
  trigger.thread = parent.seq;
  if (queueId !== undefined) q.run("UPDATE bot_queue SET trigger = ? WHERE id = ?", JSON.stringify(trigger), queueId);
  return trigger;
}

/** The routine message a thread hangs on, when this thread is a routine's own. */
function routineParent(bot: BotRecord, thread: number) {
  if (!thread) return null;
  const p = rows.get(bot.id, bot.generation, thread);
  if (!p) return null;
  if (p.body.kind === "message" && p.body.role === "assistant" && p.body.origin?.kind === "routine") return p;
  return null;
}

/**
 * Whether the routine's thread holds something the owner must see — a notice (a cap, a limit, an error, an automatic
 * continuation on its way) or a card. Then the run is never "nothing new", whatever its last words.
 */
function threadNeedsOwner(bot: BotRecord, generation: number, thread: number): boolean {
  const list = q.all<{ kind: string; body: string }>(
    "SELECT kind, body FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND kind IN ('notice', 'card') ORDER BY seq DESC LIMIT 50",
    bot.id, generation, thread);
  return list.some((r) => {
    if (r.kind === "card") return true;
    // Only a notice that needs the owner (warn/error: a cap, a limit, a failure) breaks the silence. An info notice
    // (model switched, context summarised, work carrying on by itself) stays in the thread and the run log: it must
    // not force a nothing-new report into the main chat at every run.
    let tone = "";
    try { tone = String((JSON.parse(r.body) as { tone?: unknown }).tone ?? ""); } catch { /* unreadable: no tone */ }
    return tone === "warn" || tone === "error";
  });
}

/**
 * A turn in a routine's thread ended: its message in the main chat now says the result (or that it stopped, or that
 * there was nothing to report); a turn that stopped to wait for the owner's approval says so there.
 */
export function closeRoutineThread(bot: BotRecord | null | undefined, thread: number, o: { said: string; failed: string; waiting: boolean }) {
  if (!bot) return;
  const p = routineParent(bot, thread);
  if (!p || p.body.kind !== "message" || p.body.origin?.kind !== "routine") return;
  const loc = users.localeOf(bot.userId);
  const name = p.body.origin.name;
  // The client's words only: a reasoning block that slipped into the stored text (channel/think spellings) is cut
  // here, before the quiet check, the main-chat message and every delivery destination.
  const said = stripLeakedReasoning(o.said);
  noteRunResult(p.body.origin.id, said); // routinedelivery.ts: the full result for its destination and the run_ok event
  // Destination « nowhere »: one quiet line in the chat; the result stays in the thread and the run log.
  if (!o.waiting && !o.failed && postedNowhere(p.body.origin.id)) {
    q.run("UPDATE rows SET kind = 'event' WHERE bot_id = ? AND generation = ? AND seq = ?", bot.id, p.generation, p.seq);
    rows.rewrite(bot, p.generation, p.seq, { kind: "event", event: "routine", text: gt(loc, "Routine “{name}”: done — the result is kept in its thread, not posted.", { name }) });
    return;
  }
  // L54: nothing new (stay_quiet, no words, or only "nothing new"): nothing is posted — the placeholder becomes a quiet
  // event line (no unread count, no push), and the thread with the run's steps stays reachable from the run log.
  if (!o.waiting && !o.failed && (!said || saysNothingNew(said)) && !threadNeedsOwner(bot, p.generation, thread)) {
    // OBT-138: a run started by hand (« Lancer maintenant », a test) is never silent — the person is waiting for it.
    if (trackOf(p.body.origin.id)?.byHand) {
      rows.rewrite(bot, p.generation, p.seq, { ...p.body, text: gt(loc, "Routine “{name}”: test run finished — nothing new to report.", { name }) });
      bots.bumpUnread(bot.id);
      return;
    }
    // A quiet run leaves nothing to show in its thread either: the attachments/sources its steps sent (the status
    // file it re-read and sent itself…) come off the thread's assistant messages. The files stay in the library.
    for (const r of q.all<{ seq: number; body: string }>("SELECT seq, body FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND kind = 'message' ORDER BY seq", bot.id, p.generation, thread)) {
      try {
        const b = JSON.parse(r.body) as Record<string, unknown>;
        if (b.role !== "assistant" || (!(Array.isArray(b.attachments) && b.attachments.length) && !(Array.isArray(b.sources) && b.sources.length))) continue;
        delete b.attachments; delete b.sources;
        rows.rewrite(bot, p.generation, r.seq, b as Parameters<typeof rows.rewrite>[3]);
      } catch { /* unreadable row: left as it is */ }
    }
    q.run("UPDATE rows SET kind = 'event' WHERE bot_id = ? AND generation = ? AND seq = ?", bot.id, p.generation, p.seq);
    rows.rewrite(bot, p.generation, p.seq, { kind: "event", event: "routine", quiet: true, text: gt(loc, "Routine “{name}”: nothing new.", { name }) });
    return;
  }
  // Audit 14: the reason in the reader's language with a remedy; a raw technical error goes into a line of the thread only.
  const stopped = o.failed && !o.waiting ? stopReasonText(loc, o.failed) : null;
  if (stopped?.detail) rows.append(bot, { kind: "event", event: "routine", text: technicalLine(loc, clip(stopped.detail, 400)) }, thread);
  // Waiting for the owner (an approval card in the thread): the main chat says so, so the card is never missed.
  const text = o.waiting ? gt(loc, "Routine “{name}”: waiting for your approval — open the thread.", { name })
    : o.failed ? gt(loc, "Routine “{name}”: stopped — {why} Open the thread to see the steps.", { name, why: clip(stopped!.text, 300) })
    : said ? gt(loc, "Routine “{name}”: {result}", { name, result: clip(said, 6000) })
    : gt(loc, "Routine “{name}”: done, nothing to report.", { name });
  rows.rewrite(bot, p.generation, p.seq, { ...p.body, text });
  bots.bumpUnread(bot.id);
}
