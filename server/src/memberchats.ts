import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import type { Live, Row, ServerEvent } from "./shared.js";
import { audit, bots, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * Platform item 9 (EQU07) — « Conversations privées » with a bot shared to a workspace.
 *
 * Policy (also in docs/SECURITE.md « Conversations privées » and on the bot's sharing panel), mode "private" — the default for every shared bot:
 *  - Each person of the workspace who talks to the bot has their OWN conversation with it. It is a thread of the bot's
 *    chat, opened by a marker message « Conversation privée de <nom> »; everything they write and everything the bot
 *    answers them stays in it. The bot's history (what its model sees) is per thread, so one member's turn never carries
 *    another's words.
 *  - Members, viewers AND workspace admins see only their own conversation: the rows route, the live events, the bot
 *    list's preview, the team pages (Aujourd'hui, Centre de commande, recap) and the workspace export never hold another person's private messages. A thread number they pass is
 *    ignored (their own is used).
 *  - The bot's OWNER sees every conversation (each marker message in the main chat opens it): the bot, its memory, its
 *    budget and its approvals are theirs, and the members are told so on the bot.
 *  - Mode "shared" (the owner's explicit choice, as before this change): everyone allowed reads the bot's one conversation.
 * Members in private mode can use browser speech to send messages to their thread. The call recording and server
 * voice pipeline use the main chat and are available only to the owner or in shared mode. The bot's memory is the owner's. Each person's own preferences (V1-040) are kept apart: memberprefs.ts.
 */
q.run("CREATE TABLE IF NOT EXISTS member_chat_mode (bot_id TEXT PRIMARY KEY, mode TEXT NOT NULL)");
q.run("CREATE TABLE IF NOT EXISTS member_threads (bot_id TEXT NOT NULL, generation INTEGER NOT NULL, user_id TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (bot_id, generation, user_id))");

export type MemberChatMode = "private" | "shared";
export const memberChatMode = (botId: string): MemberChatMode => (q.get<{ mode: string }>("SELECT mode FROM member_chat_mode WHERE bot_id = ?", botId)?.mode === "shared" ? "shared" : "private");

/** The member's own thread in this bot's current conversation, made on first use (a marker message in the main chat). */
export function memberThread(bot: BotRecord, user: Pick<UserRecord, "id" | "name">): number {
  const have = q.get<{ seq: number }>("SELECT seq FROM member_threads WHERE bot_id = ? AND generation = ? AND user_id = ?", bot.id, bot.generation, user.id)?.seq;
  if (have && rows.get(bot.id, bot.generation, have)) return have;
  const loc = users.localeOf(bot.userId);
  const anchor = rows.append(bot, { kind: "message", role: "user", text: tr(loc, "Private conversation of {name}", { name: user.name }), origin: { kind: "member", id: user.id, name: user.name } });
  q.run("INSERT OR REPLACE INTO member_threads (bot_id, generation, user_id, seq) VALUES (?, ?, ?, ?)", bot.id, bot.generation, user.id, anchor.seq);
  return anchor.seq;
}
const threadOf = (botId: string, generation: number, userId: string) => q.get<{ seq: number }>("SELECT seq FROM member_threads WHERE bot_id = ? AND generation = ? AND user_id = ?", botId, generation, userId)?.seq ?? null;
/** V1-040 (memberprefs.ts): the person whose private conversation this thread is (private mode only), else null. */
export const memberOfThread = (bot: BotRecord, thread: number | undefined): string | null => (thread && memberChatMode(bot.id) === "private" ? q.get<{ user_id: string }>("SELECT user_id FROM member_threads WHERE bot_id = ? AND generation = ? AND seq = ?", bot.id, bot.generation, thread)?.user_id ?? null : null);

/** For someone who is not the owner, in private mode: their own thread number (0 = nothing yet), else null (normal view). */
export function privateViewOf(bot: BotRecord, userId: string, owner: boolean): number | null {
  if (owner || bot.kind !== "agent" || memberChatMode(bot.id) !== "private") return null;
  return threadOf(bot.id, bot.generation, userId) ?? 0;
}
/**
 * Where a person finds something a conversation holds (a goal, a card, a message) on the pages that gather the work of
 * several bots: its thread; 0 when it is their own private conversation (their main chat); null when it is not theirs to see.
 */
export function threadSeenBy(userId: string, bot: BotRecord, generation: number, thread: number): number | null {
  if (bot.userId === userId || bot.kind !== "agent" || memberChatMode(bot.id) !== "private") return thread;
  return thread && threadOf(bot.id, generation, userId) === thread ? 0 : null;
}
/** Their rows, shown as their main chat (thread 0 in the reply), the marker left out. */
export function memberRows(bot: BotRecord, own: number, limit: number, before?: number): Row[] {
  if (!own) return [];
  return rows.list(bot.id, bot.generation, limit, before, own).map((r) => ({ ...r, thread: undefined }) as Row);
}
/**
 * What the bot is doing, as a person of the workspace sees it (live events and GET /bots). In private mode: the state of
 * their own conversation, shown as their main chat; for anyone else's, only whether the bot is busy.
 */
export function memberLiveView(userId: string, bot: BotRecord, live: Live): Live {
  const own = privateViewOf(bot, userId, bot.userId === userId);
  if (own === null) return live;
  const { tasks, thread, ...state } = live;
  if (own && thread === own) return state;
  const lane = own ? tasks?.find((x) => x.thread === own) : undefined; // several tasks at once: theirs is not the front one
  if (lane) return { running: lane.running, activity: lane.activity, awaiting: lane.awaiting, startedAt: lane.startedAt, queued: 0 };
  return { running: live.running, activity: null, awaiting: null, startedAt: null, queued: 0 };
}
/** A live event as a person of the workspace sees it: in private mode, only what belongs to their own conversation. */
export function memberEventView(userId: string, event: ServerEvent): ServerEvent | null {
  if (event.type === "live" || event.type === "cheer") {
    const bot = bots.byId(event.botId);
    if (!bot) return null;
    if (event.type === "live") return { ...event, live: memberLiveView(userId, bot, event.live) };
    return privateViewOf(bot, userId, bot.userId === userId) === null ? event : null; // it says what was found, in no conversation of theirs
  }
  if (event.type !== "rows") return event;
  const bot = bots.byId(event.botId);
  if (!bot || bot.userId === userId || memberChatMode(bot.id) !== "private") return event;
  const own = threadOf(bot.id, event.generation, userId);
  if (!own) return null;
  const mine = event.rows.filter((r) => r.thread === own).map((r) => ({ ...r, thread: undefined }) as Row);
  return mine.length ? { ...event, rows: mine } : null;
}
/** Private-mode rows of member conversations, for the workspace export (left out unless it is the bot's owner). */
export const isPrivateMemberText = (botId: string, viewerId: string) => memberChatMode(botId) === "private" && bots.byId(botId)?.userId !== viewerId;

export function registerMemberChatRoutes(api: Hono<any>) {
  const own = (c: Context) => {
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id") ?? "");
    return bot && bot.userId === user.id && bot.kind === "agent" ? { user, bot } : { user, bot: null };
  };
  api.get("/bots/:id/member-chats", (c) => {
    const { user, bot } = own(c);
    if (!bot) return c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
    return c.json({ mode: memberChatMode(bot.id) });
  });
  api.put("/bots/:id/member-chats", async (c) => {
    const { user, bot } = own(c);
    if (!bot) return c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
    const b = await c.req.json().catch(() => ({})) as { mode?: unknown };
    if (b.mode !== "private" && b.mode !== "shared") return c.json({ error: refusalText(c, "mode must be private or shared.") }, 400);
    q.run("INSERT INTO member_chat_mode (bot_id, mode) VALUES (?, ?) ON CONFLICT(bot_id) DO UPDATE SET mode = excluded.mode", bot.id, b.mode);
    audit(user.id, "account", `${bot.name}: conversations of the workspace ${b.mode === "private" ? "private per person" : "shared by everyone"}`, bot.id);
    return c.json({ mode: memberChatMode(bot.id) });
  });
}
