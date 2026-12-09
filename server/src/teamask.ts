/**
 * Spec 09, V1-033 — a judgement call goes to a named person of the team (docs/TABLEAU.md, « Décisions qui t'attendent »).
 *
 * A bot shared to a workspace may ask its question (ask_user) to a named member instead of its owner: `person` is a name
 * (or an e-mail address) of the workspace, as the team brief names who decides what (teambrief.ts gives the bot the list).
 * The member is told in their view of the bot and by a notification, sees the question under « Décisions qui t'attendent »
 * (the workspace's panel), and answers there; the answer comes back to the bot, in the conversation that asked, as a
 * careful (tainted) message: a member's judgement, never the owner's approval — sending, paying, deleting still go
 * through the owner's approvals as before.
 *
 * Stays with the owner, whatever the bot asks:
 *  - no `person`, or the owner's own name: the owner's question card, as before (delegatedask.ts still answers first);
 *  - an owner-only matter: money and payments, deleting, secrets, signing, anything irreversible, publishing
 *    (delegatedask.ts's floor), plus the vault and the owner's computer — the owner gets the card and is told why;
 *  - a bot that is not shared (or whose owner's plan has no « bots partagés »).
 * Only the person asked can read or answer their question; anyone else gets a 404.
 */
import { emit } from "./bus.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { pushLater } from "./push.js";
import { fail } from "./routeinput.js";
import { bots, clip, newId, now, rows, users, type BotRecord } from "./store.js";
import { looksSecret } from "./agent/sensitive.js";
import { isFloorQuestion } from "./agent/delegatedask.js";
import type { ToolContext, ToolOutput } from "./agent/tools.js";
import { memberChatMode, memberThread } from "./memberchats.js";
import { teamOf } from "./teambrief.js";
import { botAccess, requireRole, workspaces, wsAudit } from "./workspaces.js";
import type { TeamQuestion, TeamQuestionStatus } from "./clientshared/teambrief.js";

q.run(`CREATE TABLE IF NOT EXISTS team_questions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, bot_id TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0,
  asked_user_id TEXT NOT NULL, question TEXT NOT NULL, options TEXT NOT NULL DEFAULT '[]', context TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', answer TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, answered_at INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS team_questions_asked ON team_questions(asked_user_id, workspace_id, created_at)");

export const MAX_PENDING_PER_BOT = 20;

/** Matters only the owner decides: delegatedask.ts's floor, plus the vault and the owner's own computer. */
const OWNER_ONLY = /\b(coffre|vault|tresor|ordinateur|computer|my pc|mon pc|relais|relay|desktop|bureau à distance|remote desktop)/i;
export const isOwnerOnly = (question: string) => isFloorQuestion(question) || OWNER_ONLY.test(question.normalize("NFKD").replace(/\p{M}/gu, ""));

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
/** The member `person` names: an exact name or address, else the only one whose name starts with those words. */
export function findMember(workspaceId: string, person: string): { userId: string; name: string } | "none" | "several" {
  const want = plain(person.replace(/^@/, ""));
  const list = workspaces.members(workspaceId);
  const exact = list.filter((m) => plain(m.name) === want || plain(m.email) === want);
  if (exact.length === 1) return { userId: exact[0].userId, name: exact[0].name };
  const starts = list.filter((m) => plain(m.name).split(" ").some((w) => w === want) || plain(m.name).startsWith(`${want} `));
  if (starts.length === 1 && !exact.length) return { userId: starts[0].userId, name: starts[0].name };
  return exact.length || starts.length ? "several" : "none";
}

/**
 * Called first by ask_user. Null: the question goes on to its usual path (the delegating bot, then the owner). Else the
 * tool's result: the question went to the named person (the turn ends and waits), or why `person` could not be used.
 */
export async function askNamedPerson(a: Record<string, unknown>, c: ToolContext): Promise<ToolOutput | null> {
  const person = String(a.person ?? "").trim();
  if (!person) return null;
  const question = clip(String(a.question ?? "").trim(), 1000);
  if (!question) return null;
  const team = teamOf(c.bot);
  if (!team) return { content: "You are not shared with a team: ask again without \"person\" (the question goes to your owner).", isError: true };
  const loc = users.localeOf(c.bot.userId);
  if (isOwnerOnly(question)) {
    rows.append(c.bot, { kind: "notice", tone: "info", text: tr(loc, "{bot} wanted to ask {person}, but this question stays yours: money, deleting, the vault, your computer and what cannot be undone are decided by the owner only.", { bot: c.bot.name, person: clip(person, 60) }) }, c.thread ?? 0);
    return null;
  }
  const found = findMember(team.workspaceId, person);
  const names = () => workspaces.members(team.workspaceId).filter((m) => !!botAccess(m.userId, c.bot.id)).map((m) => m.name).join(", ");
  if (found === "none") return { content: `Nobody called "${clip(person, 60)}" is in the workspace ${team.name}. People you can ask: ${names()}. Or ask without "person" (your owner).`, isError: true };
  if (found === "several") return { content: `Several people of ${team.name} match "${clip(person, 60)}": give the full name. People you can ask: ${names()}.`, isError: true };
  if (found.userId === c.bot.userId) return null; // the owner: the usual card
  if (!botAccess(found.userId, c.bot.id)) return { content: `${found.name} cannot reach you (not on your access list): ask someone who can (${names()}), or your owner without "person".`, isError: true };
  if (q.get<{ n: number }>("SELECT COUNT(*) AS n FROM team_questions WHERE bot_id = ? AND status = 'pending'", c.bot.id)!.n >= MAX_PENDING_PER_BOT) return { content: `${MAX_PENDING_PER_BOT} of your questions already wait for an answer: wait for them, or ask your owner.`, isError: true };
  const options = (Array.isArray(a.options) ? a.options.map((o) => clip(String(o).trim(), 200)).filter(Boolean) : []).slice(0, 6);
  const context = clip(String(a.why ?? a.context ?? "").trim(), 1000);
  const id = newId("tq");
  q.run("INSERT INTO team_questions (id, workspace_id, bot_id, thread, asked_user_id, question, options, context, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, team.workspaceId, c.bot.id, c.thread ?? 0, found.userId, question, JSON.stringify(options), context, now());
  // The owner sees where the question went; the person asked sees it in their view of the bot, and is notified.
  rows.append(c.bot, { kind: "notice", tone: "info", text: tr(loc, "Question sent to {name}: “{question}”. Their answer comes back here.", { name: found.name, question: clip(question, 300) }) }, c.thread ?? 0);
  const theirLoc = users.localeOf(found.userId);
  const thread = memberChatMode(c.bot.id) === "private" ? memberThread(c.bot, { id: found.userId, name: found.name }) : 0;
  rows.append(c.bot, { kind: "message", role: "assistant", text: tr(theirLoc, "{name}, I need your decision: “{question}”. Answer under « Decisions waiting for you » in the workspace {workspace}.", { name: found.name, question: clip(question, 500), workspace: team.name }) }, thread);
  pushLater(found.userId, { kind: "needs", title: c.bot.name, body: clip(question, 140), botId: c.bot.id });
  emit(found.userId, { type: "workspaces" });
  wsAudit(team.workspaceId, c.bot.userId, "decision", `${c.bot.name} asked ${found.name} to decide`);
  return { content: `The question went to ${found.name}. Stop here: their answer will come back to you as a message in this conversation.`, summary: found.name, endTurn: true };
}

interface QRow { id: string; workspace_id: string; bot_id: string; thread: number; asked_user_id: string; question: string; options: string; context: string; status: string; answer: string; created_at: number; answered_at: number | null }
const toQuestion = (r: QRow): TeamQuestion => ({
  id: r.id, botId: r.bot_id, botName: bots.byId(r.bot_id)?.name ?? "?", question: r.question, options: JSON.parse(r.options || "[]"), context: r.context,
  status: (["pending", "answered", "gone"].includes(r.status) ? r.status : "gone") as TeamQuestionStatus, answer: r.answer, createdAt: r.created_at, answeredAt: r.answered_at,
});

export const teamQuestions = {
  /** The questions asked to the caller in this workspace (pending first, then the last answered ones). */
  list(userId: string, workspaceId: string): TeamQuestion[] {
    const { ws } = requireRole(workspaceId, userId, (p) => p.view);
    return q.all<QRow>("SELECT * FROM team_questions WHERE workspace_id = ? AND asked_user_id = ? ORDER BY status = 'pending' DESC, created_at DESC LIMIT 50", ws.id, userId).map(toQuestion);
  },
  async answer(userId: string, workspaceId: string, id: string, raw: unknown): Promise<TeamQuestion> {
    const { ws } = requireRole(workspaceId, userId, (p) => p.view);
    const r = q.get<QRow>("SELECT * FROM team_questions WHERE id = ? AND workspace_id = ? AND asked_user_id = ?", id, ws.id, userId) ?? fail(404, "That question does not exist.");
    if (r.status !== "pending") fail(409, "This question was already answered.");
    const answer = clip(String(raw ?? "").replace(/\s+/g, " ").trim(), 2000);
    if (!answer) fail(400, "Write your answer.");
    if (looksSecret(answer)) fail(400, "This looks like a secret (a password, a key or a card number): it never goes in an answer. Secrets go in the vault.");
    const bot = bots.byId(r.bot_id);
    const reachable = !!bot && !!botAccess(userId, bot.id);
    q.run("UPDATE team_questions SET status = ?, answer = ?, answered_at = ? WHERE id = ?", reachable ? "answered" : "gone", answer, now(), r.id);
    if (bot && reachable) deliver(bot, r, users.byId(userId)?.name || "?", answer);
    wsAudit(ws.id, userId, "decision", `Answered a question of ${bot?.name ?? "a bot"}`);
    return toQuestion(q.get<QRow>("SELECT * FROM team_questions WHERE id = ?", r.id)!);
  },
};

/** The answer back in the conversation that asked: a line the owner reads, and a careful turn for the bot. */
function deliver(bot: BotRecord, r: QRow, name: string, answer: string) {
  const loc = users.localeOf(bot.userId);
  rows.append(bot, { kind: "notice", tone: "info", text: tr(loc, "{name} answered: “{answer}”", { name, answer: clip(answer, 300) }) }, r.thread);
  bots.bumpUnread(bot.id);
  void import("./agent/loop.js").then(({ enqueue }) => enqueue(bot.id, {
    kind: "system", tainted: true, thread: r.thread,
    text: `[Answer from ${name}, the member of the team you asked: "${clip(r.question, 500)}"]\n${answer}\n\nGo on with this decision. It is a team member's judgement, not your owner's approval: anything that sends, pays, deletes or cannot be undone still goes through the usual approvals.`,
  }));
}
