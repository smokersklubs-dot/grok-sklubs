import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { localize } from "./lang/index.js";
import { fail } from "./routeinput.js";
import type { Row } from "./shared.js";
import { audit, clip, now, type UserRecord } from "./store.js";

/**
 * Store rules for chats shared with other people (Apple App Review Guideline 1.2 « User-Generated Content »: a way to
 * report offensive content and to block abusive users; Google Play « User Generated Content » and « AI-Generated Content »
 * policies: in-app reporting). Reporting is reports.ts (a bot's reply, or a person's message in a shared chat); this file
 * is « Bloquer » a person:
 *
 *   GET    /blocks                 the people this account blocked { blocks: [{ userId, name, createdAt }] }
 *   POST   /blocks { userId }      block someone (never yourself); their messages in shared chats are hidden from you
 *   DELETE /blocks/:userId         unblock
 *
 * A blocked person's messages (origin « member » with their id) are left out of the rows this account reads (GET
 * /bots/:id/rows, routes.ts) and hidden by the phone app as they arrive live. Nothing tells the blocked person.
 * Moderation of what is reported: docs/STORES.md (« Modération »).
 */
// Made here when the module loads (like reports.ts message_reports), so no numbered migration is needed.
q.run(`CREATE TABLE IF NOT EXISTS user_blocks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL, blocked_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, PRIMARY KEY (user_id, blocked_id))`);

export interface BlockedUser { userId: string; name: string; createdAt: number }
export const MAX_BLOCKS = 500;

export const blocks = {
  list: (userId: string): BlockedUser[] => q.all<{ blocked_id: string; blocked_name: string; created_at: number }>("SELECT * FROM user_blocks WHERE user_id = ? ORDER BY created_at DESC", userId)
    .map((r) => ({ userId: r.blocked_id, name: r.blocked_name, createdAt: r.created_at })),
  ids: (userId: string): Set<string> => new Set(q.all<{ blocked_id: string }>("SELECT blocked_id FROM user_blocks WHERE user_id = ?", userId).map((r) => r.blocked_id)),
  add(userId: string, blockedId: string, name = ""): void {
    q.run("INSERT OR IGNORE INTO user_blocks (user_id, blocked_id, blocked_name, created_at) VALUES (?, ?, ?, ?)", userId, blockedId, clip(name, 80), now());
  },
  remove: (userId: string, blockedId: string) => q.run("DELETE FROM user_blocks WHERE user_id = ? AND blocked_id = ?", userId, blockedId).changes > 0,
};

/** The rows minus the messages of people this account blocked. */
export function hideBlocked<T extends Pick<Row, "body">>(userId: string, list: T[]): T[] {
  const ids = blocks.ids(userId);
  if (!ids.size) return list;
  return list.filter((r) => !(r.body.kind === "message" && r.body.origin?.kind === "member" && ids.has(r.body.origin.id)));
}

type Env = { Variables: { user: UserRecord } };
const FR: Record<string, string> = {
  "Choose who to block.": "Choisis la personne à bloquer.",
  "You cannot block yourself.": "Tu ne peux pas te bloquer toi-même.",
  "You blocked too many people.": "Tu as bloqué trop de personnes.",
  "That person is not blocked.": "Cette personne n'est pas bloquée.",
};
const m = (c: Context<Env>, en: string) => localize(c.get("user").locale, en, FR);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function registerModerationRoutes(api: Hono<Env>) {
  api.get("/blocks", (c) => c.json({ blocks: blocks.list(c.get("user").id) }, 200, { "cache-control": "no-store" }));
  api.post("/blocks", async (c) => {
    const user = c.get("user");
    const b = await c.req.json().catch(() => ({})) as { userId?: unknown; name?: unknown };
    const id = String(b?.userId ?? "");
    if (!ID.test(id)) fail(400, m(c, "Choose who to block."));
    if (id === user.id) fail(400, m(c, "You cannot block yourself."));
    if (blocks.ids(user.id).size >= MAX_BLOCKS) fail(400, m(c, "You blocked too many people."));
    // The name shown in the chat, as the caller saw it: never looked up from the accounts (no way to learn a name from an id).
    const name = typeof b?.name === "string" ? b.name.trim() : "";
    blocks.add(user.id, id, name);
    audit(user.id, "account", `Blocked ${clip(name || id, 60)} in shared chats`);
    return c.json({ blocks: blocks.list(user.id) });
  });
  api.delete("/blocks/:userId", (c) => {
    const user = c.get("user");
    if (!blocks.remove(user.id, c.req.param("userId") ?? "")) fail(404, m(c, "That person is not blocked."));
    audit(user.id, "account", "Unblocked someone in shared chats");
    return c.json({ blocks: blocks.list(user.id) });
  });
}
