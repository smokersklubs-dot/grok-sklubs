import type { Hono } from "hono";
import { bots } from "./store.js";
import {
  cancelStudioTask, drainStudioTasks, forgetStudioTask, listStudioTasks, ownedStudioTask, studioTaskKinds, studioTaskStatus,
  type StudioTaskKind,
} from "./studiotasks.js";
import { refusalText } from "./apierrors.js";

/**
 * The studio's background jobs seen from the editor: follow one (progress), find the ones of a project again after
 * leaving the page, cancel, and forget a result once applied. Every route goes through the caller's own bot
 * (bots.owned) and the job's bot and generation: another account's job id reads as not found.
 */
export function registerStudioTaskRoutes(api: Hono<any>) {
  const botOf = (c: any) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id") ?? "");
    return bot && bot.kind === "agent" && !bot.hidden ? bot : null;
  };
  const noStore = { "cache-control": "no-store" };
  api.get("/bots/:id/studio-tasks", c => {
    const bot = botOf(c);
    if (!bot) return c.notFound();
    const kind = c.req.query("kind") as StudioTaskKind;
    if (!studioTaskKinds.includes(kind)) return c.json({ error: refusalText(c, "Unknown job.") }, 400);
    const key = c.req.query("key");
    if (key !== undefined && key.length > 400) return c.json({ error: refusalText(c, "Unknown job.") }, 400);
    drainStudioTasks();
    return c.json({ tasks: listStudioTasks(bot, kind, key) }, 200, noStore);
  });
  api.get("/bots/:id/studio-tasks/:task", c => {
    const bot = botOf(c), row = bot && ownedStudioTask(bot, c.req.param("task") ?? "");
    return row ? c.json(studioTaskStatus(row), 200, noStore) : c.notFound();
  });
  api.post("/bots/:id/studio-tasks/:task/cancel", c => {
    const bot = botOf(c), row = bot && ownedStudioTask(bot, c.req.param("task") ?? "");
    return row ? c.json(cancelStudioTask(row), 200, noStore) : c.notFound();
  });
  api.delete("/bots/:id/studio-tasks/:task", c => {
    const bot = botOf(c), row = bot && ownedStudioTask(bot, c.req.param("task") ?? "");
    if (!row) return c.notFound();
    forgetStudioTask(row);
    return c.json({ ok: true });
  });
}
