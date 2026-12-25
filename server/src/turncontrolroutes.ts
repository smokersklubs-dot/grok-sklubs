import type { Context, Hono } from "hono";
import { emit } from "./bus.js";
import { compactCommand, compactDoneText, localeOfBot, noticeIn } from "./agent/compactplus.js";
import { compactIfNeeded } from "./agent/memory.js";
import { threadLane } from "./agent/lanes.js";
import { enqueue, inQueue, interrupt, runningThreads, submitUserMessage } from "./agent/loop.js";
import { answerSide, sideCommand } from "./agent/sidequestion.js"; import { endRetriesOf, hasRetries } from "./agent/failures.js"; import { hasTries } from "./routinepacing.js";
import { detachNote, editNote, moveNote, removeNote, takeNote, waitingNotes } from "./agent/steering.js"; import { branchAt } from "./agent/editmessage.js";
import { askMode, setAskMode, setSectionLead } from "./agent/askrules.js"; import { askMatrix } from "./agent/askmatrix.js";
import { hasWork, isStopEmoji, stopCommand, stopText, stopWork, type StopReport } from "./agent/stopcommand.js"; import { planTyped } from "./turnplusroutes.js";
import { retriedGoals, stopRetriedGoals } from "./agent/goals.js";
import { dropWake, plannedWakes } from "./agent/waitlater.js";
import { tr } from "./i18n.js";
import { fail } from "./routeinput.js";
import { bots, rows, users, type BotRecord, type UserRecord } from "./store.js";

/**
 * Turn control from the chat (backlog A-FAIRE L63, L78, L94): typed "stop" / "tout arrêter", "/btw", "/apres", the
 * "Stop" and "Tout arrêter" buttons, and « Reprendre ma note ».
 */
const ctl = { interrupt, runningThreads, endRetries: endRetriesOf };

/** Stops and writes the report in the chat (the conversation the stop came from). */
export async function stopAndReport(bot: BotRecord, opts: { dropQueue: boolean; thread?: number }): Promise<StopReport> {
  const loc = users.localeOf(bot.userId);
  const goalsStopped = stopRetriedGoals(bot, opts.dropQueue ? undefined : opts.thread);
  const report = await stopWork(bot, opts, ctl);
  const text = stopText(loc, report, opts.dropQueue) || (goalsStopped && !report.turns ? tr(loc, "Stopped.") : "");
  if (text) rows.append(bot, { kind: "notice", tone: "info", text }, opts.thread || undefined);
  emit(bot.userId, { type: "tasks", botId: bot.id });
  return report;
}

/**
 * A message the owner typed that the server handles itself (the user's row is already in the chat): true when handled,
 * false when it goes to the bot as usual. A typed "stop" only means Stop while something runs, waits or is to be tried again.
 */
export async function typedControl(bot: BotRecord, _user: UserRecord, text: string, thread: number): Promise<boolean> {
  if (bot.kind !== "agent") return false;
  const stop = isStopEmoji(text) ? "stop" : stopCommand(text);
  if (stop === "all") { await stopAndReport(bot, { dropQueue: true }); return true; }
  if (stop === "stop" && (hasWork(bot) || retriedGoals(bot, thread).length || hasTries(bot.id) || hasRetries(bot.id))) { await stopAndReport(bot, { dropQueue: false, thread }); return true; }
  const compact = compactCommand(text); // L80 `/compact <consigne>`: summarised now, in this conversation's queue (compactplus.ts)
  if (compact) { void inQueue(bot.id, () => compactIfNeeded(bots.byId(bot.id) ?? bot, true, { thread, instruction: compact.instruction }), threadLane(bot.id, thread)).then((r) => noticeIn(bot, thread, compactDoneText(localeOfBot(bot), r)), (e) => noticeIn(bot, thread, compactDoneText(localeOfBot(bot), { changed: false, before: 0, after: 0 }, (e as Error).message))); return true; }
  if (planTyped(bot, text, thread)) return true; // L79 « /plan <demande> », « /plan off » (turnplusroutes.ts)
  const side = sideCommand(text);
  if (side?.kind === "btw") { void answerSide(bot, side.text, thread); return true; }
  // « Traite ça après »: its own turn, after the current work — never a note folded into the running turn.
  if (side?.kind === "later") { enqueue(bot.id, { kind: "user", text: side.text, thread: thread || undefined }); return true; }
  return false;
}

export function registerTurnControl<E extends { Variables: { user: UserRecord } }>(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord) {
  const ownAgent = (c: Context<E>) => { const b = ownBot(c); return b.kind === "agent" ? b : fail(400, "A group chat cannot do that."); };
  /** "Stop" (thread given: that task; none: every task of the bot) — cascades to helpers, tasks and teammates; the queue stays. */
  api.post("/bots/:id/stop", async (c) => {
    const bot = ownBot(c);
    const t = Number((await c.req.json().catch(() => ({})))?.thread);
    if (bot.kind !== "agent") { interrupt(bot.id); return c.json({ ok: true }); }
    return c.json({ ok: true, report: await stopAndReport(bot, { dropQueue: false, thread: Number.isInteger(t) && t >= 0 ? t : undefined }) });
  });
  /** "Tout arrêter": everything, queue and notes included; the answer and the chat say what was stopped and dropped. */
  api.post("/bots/:id/stop-all", async (c) => c.json({ ok: true, report: await stopAndReport(ownAgent(c), { dropQueue: true }) }));
  /** L96 « qui peut demander à qui »: "open" (default) or "hierarchy"; a section's lead (askrules.ts). */
  api.get("/team/ask-policy", (c) => c.json({ mode: askMode(c.get("user").id) }));
  api.get("/team/ask-matrix", (c) => c.json(askMatrix(c.get("user").id), 200, { "cache-control": "no-store" })); // « qui peut demander quoi à qui » (askmatrix.ts)
  api.put("/team/ask-policy", async (c) => {
    const mode = (await c.req.json().catch(() => ({})))?.mode;
    if (mode !== "open" && mode !== "hierarchy") return c.json({ error: tr(c.get("user").locale, "Unknown choice.") }, 400);
    return c.json({ mode: setAskMode(c.get("user").id, mode) });
  });
  api.put("/sections/:id/lead", async (c) => {
    const user = c.get("user");
    const botId = String((await c.req.json().catch(() => ({})))?.botId ?? "");
    const lead = bots.owned(user.id, botId);
    if (!lead || lead.kind !== "agent" || lead.sectionId !== c.req.param("id")) return c.json({ error: tr(user.locale, "That bot is not in this section.") }, 404);
    setSectionLead(user.id, lead.sectionId, lead.id);
    return c.json({ lead: lead.id });
  });
  /** L58 « file visible »: the notes typed during the work that no turn has read yet; « Retirer » takes one back. */
  api.get("/bots/:id/notes", (c) => c.json({ notes: waitingNotes(ownAgent(c).id) }));
  api.delete("/bots/:id/notes/:noteId", (c) => {
    const bot = ownAgent(c);
    if (!removeNote(bot.id, Number(c.req.param("noteId")))) return c.json({ error: tr(c.get("user").locale, "The bot has already read this message.") }, 404);
    return c.json({ ok: true, notes: waitingNotes(bot.id) });
  });
  /** OBT-043: the waits the bot planned (« repasse plus tard », agent/waitlater.ts), shown above the composer; « Annuler » drops one. */
  const waits = (botId: string) => plannedWakes(botId).map((w) => ({ id: w.id, thread: w.thread, dueAt: w.due_at, reason: w.reason }));
  api.get("/bots/:id/waits", (c) => c.json({ waits: waits(ownAgent(c).id) }));
  api.delete("/bots/:id/waits/:waitId", (c) => {
    const bot = ownAgent(c);
    const w = plannedWakes(bot.id).find((x) => x.id === Number(c.req.param("waitId")));
    if (!w || !dropWake(bot.id, w.id)) return c.json({ error: tr(c.get("user").locale, "This wait is already over.") }, 404);
    rows.append(bot, { kind: "notice", tone: "info", text: tr(c.get("user").locale, "Wait cancelled: {bot} will not come back to this by itself ({reason}).", { bot: bot.name, reason: w.reason }) }, w.thread || undefined);
    return c.json({ ok: true, waits: waits(bot.id) });
  });
  /** OBT-025 / OBT-029: rewrite a waiting note (`text`) or move it one place (`move`: -1 up, 1 down) before the bot reads it. */
  api.patch("/bots/:id/notes/:noteId", async (c) => {
    const bot = ownAgent(c), b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>, id = Number(c.req.param("noteId"));
    const loc = c.get("user").locale;
    if (b.move === -1 || b.move === 1) {
      if (!moveNote(bot.id, id, b.move)) return c.json({ error: tr(loc, "This message cannot move further, or the bot has already read it.") }, 409);
    } else {
      const text = String(b.text ?? "").trim();
      if (!text || text.length > 40_000) return c.json({ error: tr(loc, "Write the new text.") }, 400);
      const r = editNote(bot.id, id, text);
      if (r === "gone") return c.json({ error: tr(loc, "The bot has already read this message.") }, 404);
      if (r === "joined") return c.json({ error: tr(loc, "Several messages were joined into this one: it can be removed, not edited.") }, 409);
      // The chat shows the message as typed: its copy there follows the new text.
      const shown = rows.recentMessages(bot.id, bot.generation, 60, r.thread).filter((m) => m.body.kind === "message" && m.body.role === "user" && m.body.text === r.old).pop();
      if (shown?.body.kind === "message") rows.rewrite(bot, bot.generation, shown.seq, { ...shown.body, text });
    }
    return c.json({ ok: true, notes: waitingNotes(bot.id) });
  });
  /**
   * OBT-030: a note waiting in the main chat leaves the queue for a thread of its own, where the bot works on it at
   * once, alongside what it is doing. The thread hangs on the message as it shows in the chat and knows the
   * conversation up to there (a branch, agent/editmessage.ts).
   */
  api.post("/bots/:id/notes/:noteId/thread", (c) => {
    const bot = ownAgent(c), id = Number(c.req.param("noteId")), loc = c.get("user").locale;
    const waiting = waitingNotes(bot.id).find((n) => n.id === id);
    if (!waiting) return c.json({ error: tr(loc, "The bot has already read this message.") }, 404);
    if (waiting.thread !== 0) return c.json({ error: tr(loc, "This message already waits in a thread.") }, 409);
    const note = detachNote(bot.id, id);
    if (note === "gone") return c.json({ error: tr(loc, "The bot has already read this message.") }, 404);
    if (note === "joined") return c.json({ error: tr(loc, "Several messages were joined into this one: it can be removed, not moved.") }, 409);
    // The message as the chat shows it; when it is no longer among the recent ones, it is shown again and the thread hangs there.
    const shown = rows.recentMessages(bot.id, bot.generation, 60, 0).filter((m) => m.body.kind === "message" && m.body.role === "user" && m.body.text === note.text).pop()
      ?? rows.append(bot, { kind: "message", role: "user", text: note.text, attachments: note.attachments.length ? note.attachments : undefined });
    const thread = branchAt(bot, shown.seq);
    submitUserMessage(bot, note.text, false, note.attachments, undefined, thread);
    return c.json({ ok: true, thread, notes: waitingNotes(bot.id) });
  });
  /** « Reprendre ma note » (L94): the note a restart kept is sent again as a new message. */
  api.post("/bots/:id/notes/:noteId/send-again", async (c) => {
    const bot = ownAgent(c);
    const seq = Number((await c.req.json().catch(() => ({})))?.seq);
    const note = takeNote(bot.id, Number(c.req.param("noteId")));
    if (!note) return c.json({ error: tr(c.get("user").locale, "This note was already sent again, or is gone.") }, 404);
    const row = rows.get(bot.id, bot.generation, seq);
    if (row?.body.kind === "notice" && row.body.action?.kind === "note") rows.rewrite(bot, bot.generation, seq, { ...row.body, action: { ...row.body.action, status: "done" } });
    const sent = rows.append(bot, { kind: "message", role: "user", text: note.text, attachments: note.attachments.length ? note.attachments : undefined }, note.thread || undefined);
    submitUserMessage(bot, note.text, false, note.attachments, undefined, note.thread);
    return c.json({ row: sent });
  });
}
