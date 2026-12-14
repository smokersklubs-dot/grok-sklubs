/**
 * Night-shift routes (nightshift.ts, store.ts settings.nightShift): the account's night window for heavy
 * routines, read by Réglages → Points quotidiens and by a bot's profile (Limites). Registered from
 * workroutes.ts so routes.ts stays within its size ratchet.
 *   GET /night-shift                → { enabled, heavy, botIds, start, end }
 *   PUT /night-shift { ... }        → the saved settings (botIds filtered to the account's own agents)
 */
import type { Context, Hono } from "hono";
import { isHHMM } from "./nightshift.js";
import { body, fail } from "./routeinput.js";
import { settings, type UserRecord } from "./store.js";

export function registerNightShiftRoutes(api: Hono<any>) {
  const uid = (c: Context) => (c.get("user") as UserRecord).id;
  api.get("/night-shift", (c) => c.json(settings.nightShift(uid(c))));
  api.put("/night-shift", async (c) => {
    const userId = uid(c);
    const b = await body(c);
    const patch: Partial<ReturnType<typeof settings.nightShift>> = {};
    if (b.enabled !== undefined) patch.enabled = !!b.enabled;
    if (b.heavy !== undefined) patch.heavy = !!b.heavy;
    if (b.start !== undefined) { if (!isHHMM(b.start)) fail(400, "The night window start must be an HH:MM time."); patch.start = b.start; }
    if (b.end !== undefined) { if (!isHHMM(b.end)) fail(400, "The night window end must be an HH:MM time."); patch.end = b.end; }
    if (b.botIds !== undefined) {
      if (!Array.isArray(b.botIds)) fail(400, "botIds must be a list of bot ids.");
      patch.botIds = b.botIds.filter((x: unknown) => typeof x === "string");
    }
    return c.json(settings.saveNightShift(userId, patch));
  });
}
