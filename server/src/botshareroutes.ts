import type { Context, Hono } from "hono";
import { ConvError } from "./convs.js";
import { botShareHeld, createBotShare, importSharedBot, listBotShares, revokeBotShare, sharedBot, sharedBotPage } from "./botshare.js";
import { body as json, fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import { pickLocale } from "./lang/index.js";
import { config } from "./config.js";
import { SESSION_COOKIE } from "./auth.js";
import type { BotRecord, UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };
const guard = <T>(c: Context<E>, run: () => T): T => {
  try { return run(); } catch (err) { if (err instanceof ConvError) return fail(err.status, tr(c.get("user").locale, err.message)); throw err; }
};

/** « Partager ce bot » (botshare.ts): a public link to a copy of the bot, importable by whoever signs in. Owner only. */
export function registerBotShareRoutes(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord) {
  api.post("/bots/:id/share", async (c) => {
    const user = c.get("user"), bot = ownBot(c);
    const days = (await json(c)).days;
    const share = guard(c, () => createBotShare(user, bot, days));
    return c.json({ share, shares: listBotShares(user, bot) });
  });
  api.get("/bots/:id/shares", (c) => c.json({ shares: listBotShares(c.get("user"), ownBot(c)) }));
  api.delete("/bots/:id/shares/:shareId", (c) => {
    const user = c.get("user"), bot = ownBot(c);
    if (!revokeBotShare(user, bot, c.req.param("shareId"))) fail(404, tr(user.locale, "That share link does not exist."));
    return c.json({ shares: listBotShares(user, bot) });
  });
  /** Signed-in import from the public page's button (same-origin form) or the app: a copy lands on this account. */
  api.post("/bot-share/:token/import", async (c) => {
    const user = c.get("user");
    let created: { id: string; name: string };
    try { created = await importSharedBot(user, String(c.req.param("token") ?? "")); } catch (err) {
      if (err instanceof ConvError) {
        if ((c.req.header("accept") ?? "").includes("text/html")) return c.redirect(`${config.publicUrl}/api/bot-share/${String(c.req.param("token") ?? "")}`, 303);
        return fail(err.status, tr(user.locale, err.message));
      }
      throw err;
    }
    if ((c.req.header("accept") ?? "").includes("text/html")) return c.redirect(`${config.publicUrl}/`, 303);
    return c.json({ bot: created });
  });
}

/** Public (before the session check): the shared bot's card, by its secret token only. */
export function registerBotSharePublic(api: Hono<any>) {
  api.get("/bot-share/:token", (c) => {
    const token = String(c.req.param("token") ?? "");
    const bot = sharedBot(token);
    const signedIn = (c.req.header("cookie") ?? "").includes(`${SESSION_COOKIE}=`);
    return c.body(sharedBotPage(bot, token, signedIn, pickLocale(undefined, c.req.header("accept-language"))), bot ? 200 : botShareHeld(token) ? 410 : 404, {
      "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
    });
  });
}
