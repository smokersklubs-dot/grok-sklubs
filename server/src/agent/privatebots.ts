import type { Context, Hono } from "hono";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import { audit, bots, users, type BotRecord, type UserRecord } from "../store.js";
import { refusalText } from "../apierrors.js";

/**
 * Platform item 4 — « Bot privé »: a bot the owner keeps to themselves (a diary, the accounts, health…).
 *  - Every message between it and another bot (bot_message, either way) asks the owner first, each time: a strict
 *    per-call gate (tools.ts bot_message `gate`): never « always », never lifted by the owner's earlier words (fixed).
 *  - It is never in a group chat: refused when a group is made or changed (team.ts validMembers), and skipped if it was
 *    already in one (awakeMembers, team.ts dispatchToRoom / wakeInRoom). It is never chosen as the teammate that takes over
 *    a failed task (failures.ts findTeammate), and never hands its own tasks to one.
 * Off by default. Kept per bot (a table made at load, the house pattern).
 */
q.run("CREATE TABLE IF NOT EXISTS private_bots (bot_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, set_at INTEGER NOT NULL)");

export const isPrivateBot = (botId: string) => !!q.get("SELECT 1 FROM private_bots WHERE bot_id = ?", botId);
export function setPrivateBot(bot: BotRecord, on: boolean): boolean {
  if (on) q.run("INSERT OR IGNORE INTO private_bots (bot_id, user_id, set_at) VALUES (?, ?, ?)", bot.id, bot.userId, Date.now());
  else q.run("DELETE FROM private_bots WHERE bot_id = ?", bot.id);
  return isPrivateBot(bot.id);
}
/** The members a group chat may wake: never a private bot. */
export const awakeMembers = <T extends { id: string }>(members: T[]): T[] => members.filter((m) => !isPrivateBot(m.id));

/** bot_message's gate: from or to a private bot, the owner approves this one message. */
export function privateMessageGate(args: Record<string, any>, ctx: { botId: string }) {
  const me = bots.byId(ctx.botId);
  if (!me) return null;
  const target = bots.byName(me.userId, String(args.bot ?? ""));
  const mine = isPrivateBot(me.id), theirs = !!target && isPrivateBot(target.id);
  if (!mine && !theirs) return null;
  return {
    key: "private_bot_message", title: "{bot} wants to write to {to}", source: "Private bot",
    reason: mine ? "{bot} is a private bot: each message it sends to another bot waits for your yes." : "{to} is a private bot: each message another bot sends it waits for your yes.",
    vars: { to: target?.name ?? String(args.bot ?? ""), message: String(args.message ?? "").replace(/\s+/g, " ").slice(0, 300) }, note: "Message: {message}", strict: true, once: true,
  } as const;
}

export function registerPrivateBotRoutes(api: Hono<any>) {
  const own = (c: Context) => {
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id") ?? "");
    if (!bot || bot.userId !== user.id || bot.kind !== "agent") return { user, bot: null };
    return { user, bot };
  };
  api.get("/bots/:id/private", (c) => {
    const { user, bot } = own(c);
    if (!bot) return c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
    return c.json({ private: isPrivateBot(bot.id) });
  });
  api.put("/bots/:id/private", async (c) => {
    const { user, bot } = own(c);
    if (!bot) return c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
    const b = await c.req.json().catch(() => ({})) as { on?: unknown };
    if (typeof b.on !== "boolean") return c.json({ error: refusalText(c, "on must be true or false.") }, 400);
    const on = setPrivateBot(bot, b.on);
    if (on) for (const room of bots.list(user.id).filter((r) => r.kind === "room" && r.memberIds.includes(bot.id))) bots.patch(room.id, { memberIds: room.memberIds.filter((id) => id !== bot.id) });
    audit(user.id, "account", `${bot.name}: private bot ${on ? "on (taken out of its group chats)" : "off"}`, bot.id);
    return c.json({ private: on, locale: users.localeOf(user.id) });
  });
}
