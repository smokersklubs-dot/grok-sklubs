import type { Context, Hono } from "hono";
import { DeliveryError } from "./workboardpr.js";
import { createWorktree, listWorktrees, removeWorktree, worktreeDiff } from "./worktree.js";
import { body as json, fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import type { BotRecord, UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };
const fillVars = (message: string, vars: Record<string, string | number>) => message.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
const guard = (c: Context<E>, run: () => Promise<unknown>): Promise<unknown> => run().catch((err) => {
  if (err instanceof DeliveryError) return fail(err.status, tr(c.get("user").locale, fillVars(err.message, err.vars)));
  throw err;
});

/** Worktrees du bot (worktree.ts): créer/list­er/voir le diff/retirer, dans les fichiers du bot, owner only (ownBot). */
export function registerWorktreeRoutes(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord) {
  api.post("/bots/:id/worktrees", async (c) => {
    const bot = ownBot(c), b = await json(c);
    return c.json({ worktree: await guard(c, () => createWorktree(bot, b.folder, b.name, b.branch)) });
  });
  api.get("/bots/:id/worktrees", async (c) => c.json({ worktrees: await guard(c, () => listWorktrees(ownBot(c), c.req.query("folder"))) }));
  api.get("/bots/:id/worktrees/:name/diff", async (c) => c.json({ diff: await guard(c, () => worktreeDiff(ownBot(c), c.req.query("folder"), c.req.param("name"))) }));
  api.delete("/bots/:id/worktrees/:name", async (c) => c.json({ removed: await guard(c, () => removeWorktree(ownBot(c), c.req.query("folder"), c.req.param("name"))) }));
}
