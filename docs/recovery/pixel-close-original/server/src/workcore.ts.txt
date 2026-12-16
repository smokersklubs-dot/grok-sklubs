/**
 * Missions and Créations — the shared core (docs/experience/MISSIONS-CREATIONS.md): who may read or change an object,
 * the typed links, the activity log with revisions, and the live `work` event.
 *
 * Isolation: an object belongs to one account (`user_id`, the responsible bot's owner). Someone else reads it only through
 * the workspace the bot is shared to (workspaces.ts botAccess), when that bot's chats are shared or when they made it
 * themselves; anything else is "missing" (404). Nothing here trusts the client.
 */
import { emit } from "./bus.js";
import { q } from "./db.js";
import { memberChatMode, privateViewOf } from "./memberchats.js";
import { mt } from "./missioni18n.js";
import type { ConversationTarget, LinkKind, WorkAccess, WorkActor, WorkChange, WorkEvent, WorkLink, WorkServerEvent } from "./missiontypes.js";
import type { ServerEvent } from "./shared.js";
import { bots, clip, now, rows, users } from "./store.js";
import { audienceOf, botAccess } from "./workspaces.js";

export type WorkObject = "mission" | "creation";

/** A refusal the routes turn into an answer: the English text is the key (missioni18n.ts), `extra` goes in the body. */
export class WorkError extends Error {
  constructor(public status: 400 | 403 | 404 | 409, message: string, public vars: Record<string, string | number> = {}, public extra: Record<string, unknown> = {}) { super(message); }
}
export const missing = (what: WorkObject = "mission"): never => { throw new WorkError(404, what === "mission" ? "That mission does not exist." : "That creation does not exist."); };
export const bad = (message: string, vars: Record<string, string | number> = {}): never => { throw new WorkError(400, message, vars); };

/** Who acts: a person (their account id) or a bot of the account. */
export interface Actor { kind: "user" | "bot" | "system"; id: string }

/**
 * What `userId` may do with an object of `ownerId` whose responsible bot is `botId` (null: nothing at all, answer 404).
 * The owner: everything. A workspace member: read when they can see the bot and its chats are shared (or they made the
 * object), change when they may manage the bot or made it and may talk to it.
 */
export function accessOf(userId: string, o: { ownerId: string; botId: string | null; createdBy: string }): WorkAccess | null {
  if (o.ownerId === userId) return { canEdit: true, owner: true };
  if (!o.botId) return null;
  const a = botAccess(userId, o.botId);
  if (!a || a.owner || !a.canView || a.bot.userId !== o.ownerId) return null;
  const mine = o.createdBy === userId;
  if (!mine && memberChatMode(o.botId) !== "shared") return null;
  return { canEdit: a.canManage || (mine && a.canTalk), owner: false };
}

/** A message the reader may open: the owner always; a member only in a shared chat or their own private thread. */
export function canOpenMessage(userId: string, t: ConversationTarget): boolean {
  const bot = bots.byId(t.botId);
  if (!bot) return false;
  if (bot.userId === userId) return true;
  const a = botAccess(userId, bot.id);
  if (!a || !a.canView) return false;
  if (memberChatMode(bot.id) === "shared") return true;
  const own = privateViewOf(bot, userId, false);
  return own !== null && own > 0 && t.generation === bot.generation && t.thread === own;
}

/** The exact place of a message (its thread read from the row), or null when it does not exist. */
export function messageTarget(botId: string, generation: number, seq: number): ConversationTarget | null {
  const row = Number.isInteger(seq) && seq > 0 ? rows.get(botId, generation, seq) : null;
  return row ? { botId, generation, thread: row.thread ?? 0, seq } : null;
}

// ── Links ─────────────────────────────────────────────────────────────────────────────────────────────────────────
interface LinkRow { id: number; kind: string; ref: string; label: string; bot_id: string | null; generation: number | null; thread: number | null; seq: number | null; created_at: number }
const toLink = (r: LinkRow): WorkLink => ({
  id: r.id, kind: r.kind as LinkKind, ref: r.ref, label: r.label, createdAt: r.created_at,
  target: r.bot_id && r.generation != null ? { botId: r.bot_id, generation: r.generation, thread: r.thread ?? 0, seq: r.seq } : null,
});
export const MAX_LINKS = 500;

export const links = {
  of: (object: WorkObject, id: string, kind?: LinkKind) => q.all<LinkRow>(`SELECT * FROM work_links WHERE object_kind = ? AND object_id = ?${kind ? " AND kind = ?" : ""} ORDER BY id`, ...(kind ? [object, id, kind] : [object, id])).map(toLink),
  /** Adds a link once (the same kind and ref again is a no-op). True when it is new. */
  add(userId: string, object: WorkObject, id: string, kind: LinkKind, ref: string, label = "", target: ConversationTarget | null = null): boolean {
    const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM work_links WHERE object_kind = ? AND object_id = ?", object, id)!.n;
    if (n >= MAX_LINKS) throw new WorkError(409, "At most {n} links per mission or creation.", { n: MAX_LINKS });
    const r = q.run(`INSERT OR IGNORE INTO work_links (user_id, object_kind, object_id, kind, ref, label, bot_id, generation, thread, seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, object, id, kind, clip(ref, 600), clip(label, 200), target?.botId ?? null, target?.generation ?? null, target?.thread ?? null, target?.seq ?? null, now());
    return Number(r.changes) > 0;
  },
  remove: (object: WorkObject, id: string, linkId: number) => Number(q.run("DELETE FROM work_links WHERE object_kind = ? AND object_id = ? AND id = ?", object, id, linkId).changes) > 0,
  byId: (object: WorkObject, id: string, linkId: number) => { const r = q.get<LinkRow>("SELECT * FROM work_links WHERE object_kind = ? AND object_id = ? AND id = ?", object, id, linkId); return r ? toLink(r) : null; },
};

// ── Activity and revisions ──────────────────────────────────────────────────────────────────────────────────────────
const table = (o: WorkObject) => (o === "mission" ? "missions" : "creations");

/**
 * Records a change: the object's revision goes up by one (and its updated_at), one activity line is written with that
 * revision, and the live `work` event goes to everyone who may read it. `text` is an English template filled from `data`
 * at reading time, in the reader's language. Returns the new revision.
 */
export function recordChange(o: WorkObject, id: string, actor: Actor, change: WorkChange, kind: string, text: string, data: Record<string, unknown> = {}, versionId?: string): number {
  const row = q.get<{ rev: number }>(`UPDATE ${table(o)} SET rev = rev + 1, updated_at = ? WHERE id = ? RETURNING rev`, now(), id);
  if (!row) return 0;
  const owner = ownerOf(o, id);
  if (owner) q.run("INSERT INTO work_events (user_id, object_kind, object_id, rev, at, actor_kind, actor_id, kind, text, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    owner.ownerId, o, id, row.rev, now(), actor.kind, actor.id, kind, clip(text, 300), JSON.stringify(data).slice(0, 4000));
  emitWork(o, id, row.rev, change, versionId);
  return row.rev;
}

/** The first line of a new object (its revision stays 1). */
export function recordCreated(o: WorkObject, id: string, actor: Actor, text: string, data: Record<string, unknown> = {}) {
  const owner = ownerOf(o, id);
  if (!owner) return;
  q.run("INSERT INTO work_events (user_id, object_kind, object_id, rev, at, actor_kind, actor_id, kind, text, data) VALUES (?, ?, ?, 1, ?, ?, ?, 'created', ?, ?)", owner.ownerId, o, id, now(), actor.kind, actor.id, clip(text, 300), JSON.stringify(data).slice(0, 4000));
  emitWork(o, id, 1, "created");
}

/** A line of activity that changes nothing of the object (a tool its bot ran): same revision, no live event. */
export function recordActivity(o: WorkObject, id: string, actor: Actor, kind: string, text: string, data: Record<string, unknown> = {}) {
  const r = q.get<{ rev: number }>(`SELECT rev FROM ${table(o)} WHERE id = ?`, id);
  const owner = r ? ownerOf(o, id) : null;
  if (r && owner) q.run("INSERT INTO work_events (user_id, object_kind, object_id, rev, at, actor_kind, actor_id, kind, text, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    owner.ownerId, o, id, r.rev, now(), actor.kind, actor.id, kind, clip(text, 300), JSON.stringify(data).slice(0, 4000));
}

interface EventRow { id: number; rev: number; at: number; actor_kind: string; actor_id: string; kind: string; text: string; data: string }
const parse = (s: string): Record<string, unknown> => { try { const v = JSON.parse(s); return v && typeof v === "object" ? v : {}; } catch { return {}; } };

function actorView(kind: string, id: string): WorkActor {
  if (kind === "bot") return { kind: "bot", id, name: bots.byId(id)?.name ?? "—" };
  if (kind === "user") return { kind: "user", id, name: users.byId(id)?.name ?? "—" };
  return { kind: "system", id: "", name: "" };
}

/** The activity of an object, newest first, in the reader's language. `before`: an event id (older pages). */
export function activityOf(o: WorkObject, id: string, readerId: string, limit = 50, before?: number): WorkEvent[] {
  const loc = users.localeOf(readerId);
  const lim = Math.max(1, Math.min(200, Math.floor(limit) || 50));
  const list = before ? q.all<EventRow>("SELECT * FROM work_events WHERE object_kind = ? AND object_id = ? AND id < ? ORDER BY id DESC LIMIT ?", o, id, before, lim)
    : q.all<EventRow>("SELECT * FROM work_events WHERE object_kind = ? AND object_id = ? ORDER BY id DESC LIMIT ?", o, id, lim);
  return list.map((r) => {
    const data = parse(r.data);
    const vars = Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === "string" || typeof v === "number")) as Record<string, string | number>;
    return { id: r.id, rev: r.rev, at: r.at, actor: actorView(r.actor_kind, r.actor_id), kind: r.kind, text: mt(loc, r.text, vars), data };
  });
}

// ── Live events ─────────────────────────────────────────────────────────────────────────────────────────────────────
function ownerOf(o: WorkObject, id: string): { ownerId: string; botId: string | null; createdBy: string } | null {
  if (o === "mission") {
    const r = q.get<{ user_id: string; bot_id: string | null; created_by: string }>("SELECT user_id, bot_id, created_by FROM missions WHERE id = ?", id);
    return r ? { ownerId: r.user_id, botId: r.bot_id, createdBy: r.created_by } : null;
  }
  const r = q.get<{ user_id: string; bot_id: string; created_by: string }>("SELECT b.user_id, c.bot_id, c.created_by FROM creations c JOIN bots b ON b.id = c.bot_id WHERE c.id = ?", id);
  return r ? { ownerId: r.user_id, botId: r.bot_id, createdBy: r.created_by } : null;
}

/** Everyone who may read the object right now: its owner and the members of the bot's workspace allowed to. */
export function readersOf(o: WorkObject, id: string): string[] {
  const owner = ownerOf(o, id);
  if (!owner) return [];
  const others = owner.botId ? audienceOf(owner.botId).filter((u) => !!accessOf(u, owner)) : [];
  return [...new Set([owner.ownerId, ...others])];
}

/** Sends `{ type: "work", … }` to each reader (the event is not in shared.ts's union: like dashboardCards). */
export function emitWork(o: WorkObject, id: string, rev: number, change: WorkChange, versionId?: string) {
  const ev: WorkServerEvent = { type: "work", object: o, id, rev, change, ...(versionId ? { versionId } : {}) };
  for (const u of readersOf(o, id)) emit(u, ev as unknown as ServerEvent);
}

/** A short single line from free text (titles, notes). */
export const line = (v: unknown, max: number) => clip(String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim(), max);
