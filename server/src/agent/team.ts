import { emit } from "../bus.js";
import { db, q } from "../db.js";
import { hasAskReceipt, recordAskReceipt, stageAskRecovery, iteratePendingAskRecoveries, finishAskRecovery, AskReceiptConflict, type AskReceiptScope } from "./ask-receipts.js";
import { tr } from "../i18n.js";
import { byLocale, type LocaleTexts } from "../lang/index.js";
import { botQueue, bots, clip, newId, paused, rows, users, type BotRecord, type UserRecord } from "../store.js";
import { enqueue, isPaused, scheduleStoredTurn, type Trigger } from "./loop.js"; import { laneCap } from "./lanes.js";
import { BREAKER_LINE, dmChannel, postBudget, roomChannel } from "./roombudget.js";
import "./budgetstore.js"; // L53: the anti-loop state survives a restart
import { gt } from "./guardtext.js"; import { scrubHandoff } from "./handoffscrub.js"; // L46
import { answerOffer, noteBotPost, roomRouting, routeAuto } from "./roomrouting.js"; import { roomNotesText } from "./roommemory.js";
import { applyHolds, roomHolds, watchMemberTurn } from "./roomholds.js"; // L155
import { awakeMembers, isPrivateBot } from "./privatebots.js"; import { roundTable } from "./roundtable.js"; import { duplicateName, mentionsIn } from "./roommentions.js"; import { expectRoomTurn } from "../roomusage.js"; import { fail } from "../routeinput.js";

export const MAX_HOPS = 3;
export const MAX_HELPERS = 4;

/**
 * Puts a message from one bot into another bot's chat and wakes the recipient. `tainted`: the sender had
 * read outside content, so the recipient's turn is careful from the start (the message may carry it).
 */
export function deliverBotMessage(from: BotRecord, to: BotRecord, raw: string, depth: number, tainted = false, request = false, onStored?: (jobId: number) => void, missionTask?: import("./turn-request.js").MissionTaskRef) {
  if (from.userId !== to.userId) throw new Error("Cross-account agent handoff refused");
  const text = scrubHandoff(from.userId, raw);
  const ownThread = request && laneCap(to.id) > 1 && !to.parentId;
  // Lanes (lanes.ts): where the bot runs several tasks at once, a teammate's REQUEST is worked on in the thread under its
  // message, so it never holds the owner's main chat. A report coming back (a helper's, an answer) stays in the main chat:
  // the bot passes it on to the owner there.
  persistHandoff(from, to, text, seq => ({ kind: "bot", fromName: from.name, text, depth: depth + 1, tainted, ...(missionTask ? { missionTask } : {}), ...(request ? {} : { report: true }), ...(ownThread ? { thread: seq } : {}) }), onStored);
}

/** One native SQLite transaction for the visible message and its durable queue row.
 * Schedule only after commit; the existing restart recovery owns pending rows.
 */
function persistHandoff(from: BotRecord, to: BotRecord, text: string, makeTrigger: (seq: number) => Trigger, onStored?: (jobId: number) => void) {
  let saved: { id: number; trigger: Trigger } | undefined;
  const row = rows.append(to, { kind: "message", role: "user", text, origin: { kind: "bot", id: from.id, name: from.name } }, undefined, seq => {
    const trigger = makeTrigger(seq);
    const id = botQueue.addHandoff(from, to, trigger);
    onStored?.(id);
    saved = { id, trigger };
  });
  if (!saved) throw new Error("Agent handoff was not persisted");
  const job = saved as { id: number; trigger: Trigger };
  scheduleStoredTurn(job.id, to.id, job.trigger);
  return row;
}

/**
 * L53 — a bot-to-bot delivery that no tool counted (a helper's last words going back to its parent, an answer that
 * arrives after its wait ended) goes through the same anti-loop limits as bot_message (roombudget.ts, channel
 * "dm:<a>:<b>"), so the breaker applies outside group chats too. Refused: nothing is delivered and the recipient's chat
 * says why, once. Returns whether it was delivered.
 */
export function deliverCounted(from: BotRecord, to: BotRecord, text: string, depth: number, tainted = false, onStored?: (jobId: number) => void): boolean {
  if (from.userId !== to.userId) return false;
  const v = postBudget.attempt(to.userId, { channel: dmChannel(from.id, to.id), botId: from.id, text, now: Date.now() });
  if (v.allow) { deliverBotMessage(from, to, text, depth, tainted, false, onStored); return true; }
  const loc = users.localeOf(to.userId);
  if (v.opened || v.rule === "bounce") rows.append(to, { kind: "notice", tone: "warn", text: v.rule === "bounce" ? gt(loc, "{from} handed back a request {to} had already passed on: stopped, so they do not pass it around in circles.", { from: from.name, to: to.name }) : `${tr(loc, BREAKER_LINE)} ${gt(loc, "Loop between bots stopped: {from} kept sending work back and forth with {to}. Write to {to} to get it going again.", { from: from.name, to: to.name })}` });
  return false;
}

// ── Ask another bot and wait for its answer (bot_message with wait: true) ───
/**
 * Where a waited-for answer goes: the asking bot and the id of its wait. It rides on the "bot" trigger (so it is kept in
 * the durable queue, bot_queue) and on the answering turn (Turn.ask, and PausedTurn.ask while that turn waits for its
 * owner's approval). Same idea as SuperBot's ask/wait between agents (superbot server/src/runner.rs, where a run that asks
 * another agent waits on that agent's result; server/src/main.rs routes it): here the answer is the answering turn's last
 * words, and when nobody waits any more it goes out the ordinary way, as a message.
 */
export interface AskRoute { id: string; fromId: string; fromGeneration?: number; toId?: string; toGeneration?: number }

export type AskOutcome =
  | { kind: "reply"; text: string; tainted: boolean; receipt?: AskReceiptScope }
  /** The answering turn ended without words (stay_quiet, or a failure it reported in its own chat). */
  | { kind: "silent" }
  /** The answering turn stopped to ask its owner for an approval: its answer will come later, as a message. */
  | { kind: "pending" }
  | { kind: "failed"; reason: string };

const askWaiters = new Map<string, (o: AskOutcome) => void>();
/** L63: the teammates' threads working right now on a question a bot asked with wait (asking bot → [teammate, thread]). */
const askLanes = new Map<string, { fromId: string; toId: string; thread: number }>();
export const teammateLanes = (fromId: string) => [...askLanes.values()].filter((l) => l.fromId === fromId);
/** Who waits on whom right now (asking bot → bots it waits on, with a count for parallel waits). */
const waitEdges = new Map<string, Map<string, number>>();

function addEdge(from: string, to: string, d: 1 | -1) {
  const m = waitEdges.get(from) ?? new Map<string, number>();
  const n = (m.get(to) ?? 0) + d;
  if (n > 0) m.set(to, n); else m.delete(to);
  if (m.size) waitEdges.set(from, m); else waitEdges.delete(from);
}

/** True when `start` waits, directly or through others, on `goal`: `goal` waiting on `start` would never end. */
export function waitsOn(start: string, goal: string): boolean {
  const seen = new Set<string>();
  const todo = [start];
  while (todo.length) {
    const cur = todo.pop()!;
    if (cur === goal) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of waitEdges.get(cur)?.keys() ?? []) todo.push(next);
  }
  return false;
}

/**
 * The answering turn is over (or paused): its answer goes to whoever still waits for it; when nobody does (the wait timed
 * out, the asking turn was stopped, the server restarted), the answer is delivered as an ordinary message instead — so it
 * is queued durably once. A live offer is not proof of consumption; a paused turn retains its route.
 */
export function settleAsk(to: BotRecord, route: AskRoute, o: { lastText: string; tainted: boolean; depth: number; failed: string; paused: boolean }) {
  const from = bots.byId(route.fromId);
  const current = bots.byId(to.id);
  if (!from || !current || from.kind !== "agent" || current.kind !== "agent" || from.userId !== to.userId ||
      current.userId !== to.userId || current.generation !== to.generation ||
      (route.fromGeneration !== undefined && route.fromGeneration !== from.generation) ||
      (route.toId !== undefined && route.toId !== to.id) ||
      (route.toGeneration !== undefined && route.toGeneration !== to.generation)) return;
  const scope: AskReceiptScope = { userId: to.userId, askId: route.id, askerId: from.id, responderId: to.id,
    askerGeneration: from.generation, responderGeneration: to.generation };
  if (hasAskReceipt(db, scope)) return;
  const waiter = askWaiters.get(route.id);
  if (o.paused) { if (waiter) { askWaiters.delete(route.id); waiter({ kind: "pending" }); } return; }
  const text = scrubHandoff(to.userId, o.lastText.trim());
  const outcome: AskOutcome = o.failed ? { kind: "failed", reason: o.failed } : text ? { kind: "reply", text, tainted: o.tainted } : { kind: "silent" };
  try {
    // An in-process offer is deliberately not called a durable consumer acknowledgement.
    if (waiter) {
      q.tx(() => {
        recordAskReceipt(db, scope, outcome.kind === "reply" ? "live_offered" : "no_reply");
        if (outcome.kind === "reply") stageAskRecovery(db, scope, text);
      });
      askWaiters.delete(route.id);
      waiter(outcome.kind === "reply" ? { ...outcome, receipt: scope } : outcome);
      return;
    }
    if (outcome.kind !== "reply") { recordAskReceipt(db, scope, "no_reply"); return; }
    const delivered = deliverCounted(to, from, text, o.depth, o.tainted, id => recordAskReceipt(db, scope, "queued", id));
    if (!delivered) recordAskReceipt(db, scope, "blocked");
  } catch (error) {
    // A racing duplicate rolls back the message + queue insertion; never enqueue it again here.
    if (!(error instanceof AskReceiptConflict)) throw error;
  }
}

const RECOVERY_NOTICE: LocaleTexts<string> = {
  en: "Inter-agent reply recovered after interruption. Original receipt unconfirmed. No action was replayed. Review the result:",
  fr: "Réponse inter-agent récupérée après interruption. Réception initiale non confirmée. Aucune action n'a été relancée. Vérifiez le résultat :",
  es: "Respuesta entre agentes recuperada tras una interrupción. La recepción original no está confirmada. No se repitió ninguna acción. Revisa el resultado:",
  de: "Antwort zwischen Agenten nach einer Unterbrechung wiederhergestellt. Der ursprüngliche Empfang ist nicht bestätigt. Keine Aktion wurde erneut ausgeführt. Prüfe das Ergebnis:",
  it: "Risposta tra agenti recuperata dopo un’interruzione. Ricezione originale non confermata. Nessuna azione è stata rieseguita. Verifica il risultato:",
  pt: "Resposta entre agentes recuperada após uma interrupção. Recebimento original não confirmado. Nenhuma ação foi repetida. Confira o resultado:",
  zh: "中断后已恢复智能体之间的回复。原始接收状态尚未确认。未重新执行任何操作。请检查结果：",
};

const RECOVERY_UNAVAILABLE: LocaleTexts<string> = {
  en: "An inter-agent receipt remains unconfirmed after interruption. Review your conversations. No result was replayed.",
  fr: "Une réception inter-agent reste non confirmée après interruption. Consultez vos conversations. Aucun résultat n'a été rejoué.",
  es: "Una recepción entre agentes sigue sin confirmarse tras una interrupción. Revisa tus conversaciones. No se reprodujo ningún resultado.",
  de: "Ein Empfang zwischen Agenten bleibt nach einer Unterbrechung unbestätigt. Prüfe deine Unterhaltungen. Kein Ergebnis wurde erneut abgespielt.",
  it: "Una ricezione tra agenti resta non confermata dopo un’interruzione. Controlla le tue conversazioni. Nessun risultato è stato riprodotto.",
  pt: "Um recebimento entre agentes continua sem confirmação após uma interrupção. Confira suas conversas. Nenhum resultado foi reproduzido.",
  zh: "中断后仍有一条智能体间的接收记录未确认。请查看你的对话。未重放任何结果。",
};

/** Cold start only. Restore an admissible reply as a notice for the owner, not a model turn.
 * Never re-run a teammate or an external action. A persisted paused batch still owns its pending receipt.
 */
export function recoverUnconfirmedAsks(): void {
  for (const receipt of iteratePendingAskRecoveries(db)) {
    const caller = bots.byId(receipt.askerId);
    if (caller && paused.lanes<{ askReceipts?: AskReceiptScope[] }>(caller.id).some(l => l.state.askReceipts?.some(s =>
      s.userId === receipt.userId && s.askId === receipt.askId && s.askerId === receipt.askerId &&
      s.responderId === receipt.responderId && s.askerGeneration === receipt.askerGeneration && s.responderGeneration === receipt.responderGeneration))) continue;
    const locale = users.localeOf(receipt.userId);
    if (caller?.userId === receipt.userId && caller.generation === receipt.askerGeneration && receipt.recoveryText) {
      try {
        const heading = byLocale(locale, RECOVERY_NOTICE);
        rows.append(caller, { kind:"notice", tone:"warn", text:heading+"\n\n"+scrubHandoff(caller.userId,receipt.recoveryText) }, 0, () => {
          if (!finishAskRecovery(db,receipt,"notice")) throw new AskReceiptConflict();
        });
        continue;
      } catch (error) {
        if (!(error instanceof AskReceiptConflict)) { console.error("[ask recovery]",error); continue; }
      }
    }
    // A revoked/stale/private/shared or legacy reply must not cross chat boundaries. Owner-only audit, no content.
    try {
      q.tx(() => {
        if (!finishAskRecovery(db,receipt,"unavailable")) return;
        q.run("INSERT INTO audit (user_id, at, bot_id, kind, text) VALUES (?, ?, NULL, 'system', ?)", receipt.userId, Date.now(),
          byLocale(locale, RECOVERY_UNAVAILABLE));
      });
    } catch (error) { console.error("[ask recovery audit]",error); }
  }
}

export type WaitResult = AskOutcome | { kind: "timeout" } | { kind: "stopped" };

/**
 * Puts the message in the other bot's chat and queues its turn, like deliverBotMessage, then waits for that turn's
 * answer for up to `timeoutMs`, or until the asking turn is stopped (`signal`, which also fires at a subscription turn's
 * time limit). On timeout or stop the wait simply ends: the answer will arrive later as a message (settleAsk).
 */
export async function askAndWait(from: BotRecord, to: BotRecord, text: string, depth: number, tainted: boolean, timeoutMs: number, signal: AbortSignal): Promise<WaitResult> {
  if (from.userId !== to.userId) return { kind: "failed", reason: "Cross-account agent handoff refused" };
  if (signal.aborted) return { kind: "stopped" };
  if (from.id === to.id || waitsOn(to.id, from.id)) return { kind: "failed", reason: "Circular agent handoff refused" };
  text = scrubHandoff(from.userId, text);
  const route: AskRoute = { id: newId("ask"), fromId: from.id, fromGeneration: from.generation, toId: to.id, toGeneration: to.generation };
  addEdge(from.id, to.id, 1);
  let timer: NodeJS.Timeout | null = null;
  let onAbort: (() => void) | null = null;
  try {
    const answer = new Promise<WaitResult>((resolve) => {
      askWaiters.set(route.id, resolve);
      const finishWait = (outcome: WaitResult) => { askWaiters.delete(route.id); resolve(outcome); };
      timer = setTimeout(() => finishWait({ kind: "timeout" }), timeoutMs);
      onAbort = () => finishWait({ kind: "stopped" });
      if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
    });
    if (signal.aborted) return { kind: "stopped" };
    const ownThread = laneCap(to.id) > 1 && !to.parentId;
    const row = persistHandoff(from, to, text, seq => ({ kind: "bot", fromName: from.name, text, depth: depth + 1, tainted, ask: route, ...(ownThread ? { thread: seq } : {}) }));
    if (ownThread) askLanes.set(route.id, { fromId: from.id, toId: to.id, thread: row.seq });
    return await answer;
  } finally {
    askWaiters.delete(route.id); askLanes.delete(route.id);
    if (timer) clearTimeout(timer);
    if (onAbort) signal.removeEventListener("abort", onAbort);
    addEdge(from.id, to.id, -1);
  }
}

export function startHelper(parent: BotRecord, goal: string, label: string | undefined, depth: number, tainted = false): BotRecord {
  const short = clip((label || goal).replace(/\s+/g, " ").trim(), 32);
  const helper = bots.create(parent.userId, {
    name: `${parent.name} › ${short}`, label: tr(users.localeOf(parent.userId), "Helper"), description: tr(users.localeOf(parent.userId), "Temporary helper working for {name}.", { name: parent.name }),
    shape: parent.shape, color: parent.color, mode: parent.mode, effort: parent.effort, model: parent.model, autonomy: parent.autonomy,
    hidden: true, parentId: parent.id,
  });
  deliverBotMessage(parent, helper, goal, depth, tainted);
  return helper;
}

/** Names mentioned with "@" in a room message. "@everyone" / "@all" address the whole room. */
function mentioned(text: string, members: BotRecord[]): BotRecord[] {
  return mentionsIn(text, members).targets; // an @name two members share wakes nobody (roommentions.ts)
}

/**
 * Decides who answers a message in a group chat: whoever is mentioned; when nobody is, the room's rule — the first
 * member ("lead"), all of them ("everyone"), nobody ("mentions"), or "auto": a quick choice of the best member for this
 * message (agent/roomrouting.ts), which never overrides a mention. Bots reply into the room through their room_post
 * tool, or stay quiet.
 * `thread`: the message was posted in a thread (the seq it hangs on). Mentions work the same; when nobody is
 * mentioned, the bots already in that thread (or the bot whose message started it) answer, else the room's rule.
 */
export function dispatchToRoom(room: BotRecord, user: UserRecord, text: string, fromBot: BotRecord | null, depth: number, tainted = false, thread = 0) {
  // A human wrote in the room: its anti-loop breaker closes and its counters start over (roombudget.ts).
  if (!fromBot) postBudget.human(room.userId, roomChannel(room.id));
  // A member's post may be the offer it was asked to make first (« Proposer avant de commencer »): note where it is.
  else noteBotPost(room, fromBot, thread);
  // A member that belongs to someone else (however it got on the list) is never woken by this room.
  const all = room.memberIds.map((id) => bots.byId(id)).filter((b): b is BotRecord => !!b && b.kind === "agent" && b.userId === room.userId);
  // "Pause": a paused member is skipped and the room goes on with the others. One that was called by name says so in the
  // room (once per message), so whoever wrote knows not to wait for it.
  // L155: « stop @Léa » / « reprends @Léa » (roomholds.ts): a member on hold in this group is woken by none of its messages.
  let members = awakeMembers(all.filter((m) => !isPaused(m))); // never a private bot (privatebots.ts)
  if (!fromBot) {
    const h = applyHolds(room, text, members, mentioned(text, all).map((m) => m.id), thread);
    if (h.consumed) return;
    members = h.awake;
  } else { const held = new Set(roomHolds.list(room.id)); members = members.filter((m) => !held.has(m.id)); }
  const unclear = mentionsIn(text, all).ambiguous; if (unclear.length && !fromBot) rows.append(room, { kind: "notice", tone: "warn", text: tr(users.localeOf(room.userId), "Two members of this group are called {name}: rename one of them so @{name} is clear. Nobody was woken by that name.", { name: unclear[0] }) });
  const asleep = mentioned(text, all).filter((m) => m.id !== fromBot?.id && isPaused(m));
  if (asleep.length && depth < MAX_HOPS) {
    const loc = users.localeOf(room.userId);
    rows.append(room, { kind: "notice", tone: "info", text: asleep.length === 1 ? tr(loc, "{bot} is paused and will not answer until it is resumed.", { bot: asleep[0].name }) : tr(loc, "{bots} are paused and will not answer until they are resumed.", { bots: asleep.map((m) => m.name).join(", ") }) }, thread);
  }
  let targets = mentioned(text, members).filter((m) => m.id !== fromBot?.id);
  const parent = thread ? rows.get(room.id, room.generation, thread) : null;
  if (!targets.length && !fromBot && parent) {
    const inThread = new Set<string>();
    for (const r of [parent, ...rows.list(room.id, room.generation, 200, undefined, thread)])
      if (r.body.kind === "message" && r.body.origin?.kind === "bot") inThread.add(r.body.origin.id);
    targets = members.filter((m) => inThread.has(m.id));
  }
  // A yes (or a no) to a member's offer to take a task goes to that member, without anything else (roomrouting.ts).
  if (!targets.length && !fromBot && depth < MAX_HOPS && answerOffer(room, user, text, members, thread)) return;
  // « Tour de table » (roundtable.ts): the members answer one after another, once each.
  if (!targets.length && room.roomRule === "roundtable") { roundTable(room, user, text, fromBot, depth, tainted, thread, members); return; }
  // "auto": the choice takes a moment (at most ~1.5 s); the chosen member is woken from there, through wakeInRoom.
  if (!targets.length && !fromBot && room.roomRule === "auto") { if (depth < MAX_HOPS) void routeAuto(room, user, text, members, thread); return; }
  // Nobody mentioned: the room's rule decides. "lead" = the first member; "everyone" = all of them; "mentions" = nobody.
  if (!targets.length && !fromBot) targets = room.roomRule === "everyone" ? members : room.roomRule === "mentions" ? [] : members.slice(0, 1);
  if (depth >= MAX_HOPS) return;
  wakeInRoom(room, user, text, fromBot, depth, tainted, thread, targets);
}

/**
 * Wakes these members of the room on a message: each gets the message, who wrote it, the roster, the thread it is in,
 * and how to answer (room_post) or not (stay_quiet). `notes`: extra lines for one member (why it was picked, an offer to
 * make first…). A discreet room (roomrouting.ts) tells them never to chime in unasked.
 */
export function wakeInRoom(room: BotRecord, user: UserRecord, text: string, fromBot: BotRecord | null, depth: number, tainted: boolean, thread: number, targets: BotRecord[], notes?: Map<string, string>) {
  if (depth >= MAX_HOPS || !targets.length) return;
  const members = awakeMembers(room.memberIds.map((id) => bots.byId(id)).filter((b): b is BotRecord => !!b && b.kind === "agent" && b.userId === room.userId && !isPaused(b)));
  const parent = thread ? rows.get(room.id, room.generation, thread) : null;
  const roster = members.map((m) => m.name).join(", ");
  const about = parent && parent.body.kind === "message"
    ? `This was posted in thread number ${thread} of the group, a side conversation on this message${parent.body.origin?.kind === "bot" ? ` by ${parent.body.origin.name}` : parent.body.role === "user" ? ` by ${user.name}` : ""}: "${clip(parent.body.text || "(a file)", 600)}".\n`
    : "";
  const quiet = roomRouting.get(room.id).discreet
    ? "\nThis group is set to discreet: answer only what you were asked or what is clearly for you; never add unprompted remarks. When the message is not for you, call stay_quiet." : "";
  for (const target of targets) {
    if (target.userId !== room.userId || target.kind !== "agent" || roomHolds.held(room.id, target.id)) continue;
    watchMemberTurn(room, target, thread); expectRoomTurn(target.id, room.id); // L155: its time limit in this group, if it has one; its cost counts for the group (roomusage.ts)
    const note = notes?.get(target.id);
    enqueue(target.id, {
      kind: "system", depth: depth + 1, tainted: !!fromBot && tainted, unattended: !!fromBot || undefined,
      text: `New message in the group chat "${room.name}" (members: ${roster}).\n${about}${fromBot ? fromBot.name : user.name} wrote: ${text}\n\n` +
        `If you have something useful to add, answer in the group with room_post (room "${room.name}"${thread ? `, thread ${thread}` : ""}). Mention a teammate with @Name to bring them in. If there is nothing worth saying, call stay_quiet.${quiet}${note ? `\n${note}` : ""}${roomNotesText(room)}`, // audit DS-Bot #58: the group's own notes (roommemory.ts)
    });
  }
}

export function createRoom(userId: string, name: string, memberIds: string[]): BotRecord {
  const room = bots.create(userId, { kind: "room", name, label: tr(users.localeOf(userId), "Group"), description: tr(users.localeOf(userId), "Group chat with {n} bots.", { n: memberIds.length }), shape: "squircle", color: "slate", memberIds });
  emit(userId, { type: "roster" });
  return room;
}

/** Valid room members: the user's own visible agent bots, without duplicates. */
export function validMembers(userId: string, ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  for (const id of ids) {
    const b = typeof id === "string" ? bots.owned(userId, id) : null;
    if (b && b.kind === "agent" && !b.hidden && !isPrivateBot(b.id)) seen.add(b.id); // a private bot is never a group member
  }
  const twice = duplicateName([...seen].map((id) => bots.byId(id)!)); // refused, never guessed (roommentions.ts)
  if (twice) fail(400, tr(users.localeOf(userId), "Two of these bots are called {name}: rename one of them first, so @{name} names only one.", { name: twice }));
  return [...seen];
}
