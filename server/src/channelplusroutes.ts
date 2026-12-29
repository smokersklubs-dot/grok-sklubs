/**
 * Channel routes added with « Tester la connexion » (Hermes line 69, slacktest.ts) and « Renvoyer » (DS-Bot row 127,
 * channelresend.ts). Owner only, through the same ownAgent check as channelroutes.ts.
 *
 *   POST /bots/:id/channels/slack/test → SlackTest (never changes anything, never returns a token)
 *   POST /bots/:id/resend/:rid         → { ok: true } | 409 { error } in the owner's words
 */
import type { Context, Hono } from "hono";
import { resend, ResendRefused } from "./channelresend.js";
import { testSlack } from "./slacktest.js";
import type { BotRecord, UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

export function registerChannelPlusRoutes(api: Hono<any>, ownAgent: (c: Context) => BotRecord) {
  const loc = (c: Context) => (c.get("user") as UserRecord | undefined)?.locale;
  api.post("/bots/:id/channels/slack/test", async (c) => { const bot = ownAgent(c); return c.json(await testSlack(bot.id, loc(c))); });
  api.post("/bots/:id/resend/:rid", async (c) => {
    const bot = ownAgent(c);
    try { await resend(bot, c.req.param("rid") ?? ""); return c.json({ ok: true }); } catch (err) {
      if (err instanceof ResendRefused) return c.json({ error: refusalText(c, err.message) }, 409);
      throw err;
    }
  });
}
