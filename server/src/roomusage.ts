import type { Hono } from "hono";
import { q } from "./db.js";
import { bots } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * OPENMAUSBOT sweep « Groupes — consommation par groupe » (our own code): what a group chat costs. When a member is woken
 * by a group (agent/team.ts wakeInRoom → expectRoomTurn), the turn that answers that wake (loop.ts → noteRoomTurn) has its
 * model and service costs (agent/spend.ts addSpend → noteRoomSpend) added to the group, per member and per day. Any other
 * turn of the bot ends that attribution. A member working in several lanes at once may see a cost of a parallel lane
 * counted for the group: the figure is an estimate, said so in the app. Kept 400 days (table at module load).
 */
q.run("CREATE TABLE IF NOT EXISTS room_usage (room_id TEXT NOT NULL, bot_id TEXT NOT NULL, day TEXT NOT NULL, usd REAL NOT NULL, PRIMARY KEY (room_id, bot_id, day))");

const ROOM_WAKE = /^New message in the group chat "/;
const expected = new Map<string, string[]>();
const active = new Map<string, string>();
const day = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);

/** A group just queued a wake for this member. */
export function expectRoomTurn(botId: string, roomId: string) {
  const list = expected.get(botId) ?? [];
  list.push(roomId);
  expected.set(botId, list.slice(-20));
}
/** A turn of this bot starts: a group's wake makes the group pay for it; anything else stops the attribution. */
export function noteRoomTurn(botId: string, triggerText: string | undefined) {
  if (triggerText && ROOM_WAKE.test(triggerText)) {
    const room = expected.get(botId)?.shift();
    if (room) { active.set(botId, room); return; }
  }
  active.delete(botId);
}
/** Every cost billed to a bot (agent/spend.ts addSpend). */
export function noteRoomSpend(botId: string, usd: number) {
  const room = active.get(botId);
  if (!room || !(usd > 0)) return;
  q.run("INSERT INTO room_usage (room_id, bot_id, day, usd) VALUES (?, ?, ?, ?) ON CONFLICT(room_id, bot_id, day) DO UPDATE SET usd = usd + excluded.usd", room, botId, day(), usd);
}

export interface RoomUsage { todayUsd: number; monthUsd: number; byMember: { botId: string; name: string; monthUsd: number }[]; estimate: true }
export function roomUsage(roomId: string, at = Date.now()): RoomUsage {
  const today = day(at), month = today.slice(0, 7);
  q.run("DELETE FROM room_usage WHERE day < ?", day(at - 400 * 86_400_000));
  const rows = q.all<{ bot_id: string; usd: number }>("SELECT bot_id, SUM(usd) AS usd FROM room_usage WHERE room_id = ? AND day >= ? GROUP BY bot_id ORDER BY usd DESC", roomId, `${month}-01`);
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  return {
    todayUsd: round(q.get<{ usd: number | null }>("SELECT SUM(usd) AS usd FROM room_usage WHERE room_id = ? AND day = ?", roomId, today)?.usd ?? 0),
    monthUsd: round(rows.reduce((n, r) => n + r.usd, 0)),
    byMember: rows.map((r) => ({ botId: r.bot_id, name: bots.byId(r.bot_id)?.name ?? "?", monthUsd: round(r.usd) })),
    estimate: true,
  };
}

/** GET /rooms/:id/usage — the signed-in account's own group only. */
export function registerRoomUsageRoutes(api: Hono<any>) {
  api.get("/rooms/:id/usage", (c) => {
    const room = bots.owned(c.get("user").id, c.req.param("id"));
    if (!room || room.kind !== "room") return c.json({ error: refusalText(c, "That group does not exist.") }, 404);
    return c.json({ usage: roomUsage(room.id) });
  });
}
