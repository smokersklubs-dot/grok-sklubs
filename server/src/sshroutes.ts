import type { Context, Hono } from "hono";
import { ConvError } from "./convs.js";
import { addSshTarget, listSshTargets, removeSshTarget, testSshTarget } from "./sshcomputers.js";
import { body as json, fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import type { BotRecord, UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };
const guard = <T>(c: Context<E>, run: () => T): T => {
  try { return run(); } catch (err) { if (err instanceof ConvError) return fail(err.status, tr(c.get("user").locale, err.message)); throw err; }
};

/** Ordinateurs SSH (sshcomputers.ts): owner only (ownBot); the private key is accepted once, sealed, never resent. */
export function registerSshRoutes(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord) {
  api.post("/bots/:id/ssh-computers", async (c) => {
    const user = c.get("user"), bot = ownBot(c), b = await json(c);
    return c.json({ target: guard(c, () => addSshTarget(user, bot, b)), targets: listSshTargets(bot) });
  });
  api.get("/bots/:id/ssh-computers", (c) => c.json({ targets: listSshTargets(ownBot(c)) }));
  api.post("/bots/:id/ssh-computers/:tid/test", async (c) => {
    const bot = ownBot(c);
    try { return c.json(await testSshTarget(bot, c.req.param("tid"))); }
    catch (err) { if (err instanceof ConvError) return fail(err.status, tr(c.get("user").locale, err.message)); throw err; }
  });
  api.delete("/bots/:id/ssh-computers/:tid", (c) => {
    const bot = ownBot(c);
    return c.json({ removed: guard(c, () => removeSshTarget(bot, c.req.param("tid"))) });
  });
}
