/**
 * L184 routes — polls (polls.ts), pinned dashboard (dashboardpins.ts), link preview (linkpreview.ts), apps' own notices
 * (appevents.ts), metrics (metrics.ts). Behind the session unless said; the owner's own bots only (another account's
 * answers 404).
 *   POST   /bots/:id/polls                 { question, options[], multi, thread }  posts a poll card; the bot(s) are asked to vote
 *   POST   /polls/:pollId/vote             { choices: number[] (0-based) }          the owner's vote (replaces the previous one)
 *   POST   /polls/:pollId/close
 *   POST   /bots/:id/cards/:seq/pin        pins a view card to the dashboard
 *   GET    /dashboard/pins | DELETE /dashboard/pins/:id | POST /dashboard/pins/:id/move { dir: -1 | 1 }
 *   GET    /dashboard/cards | DELETE /dashboard/cards/:id   cards the bots keep (botcards.ts, docs/TABLEAU-DE-BORD.md)
 *   GET    /catalogue | POST /catalogue/bots/:id/install    ready-made bots (botcatalogue.ts, docs/CATALOGUE.md)
 *   GET    /link-preview?url=…             title, description, site of a public page (60 per minute per account)
 *   GET    /bots/:id/app-events            notices of the apps this bot may use
 *   GET    /usage-metrics                  the account's numbers
 *   GET    /metrics (public, METRICS_TOKEN) registerMetricsRoute, before the session check
 */
import type { Context, Hono } from "hono";
import { submitUserMessage } from "./agent/loop.js";
import { dispatchToRoom } from "./agent/team.js";
import { appEventsFor } from "./appevents.js";
import { dashboard } from "./dashboardpins.js";
import { botCards } from "./botcards.js";
import { registerCatalogueRoutes } from "./botcatalogue.js";
import { linkPreview } from "./linkpreview.js";
import { favicon, faviconHost } from "./favicon.js";
import { metricsAllowed, prometheusText, usageMetrics } from "./metrics.js";
import { pollText, polls } from "./polls.js";
import { body, fail } from "./routeinput.js";
import type { BotRecord, UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

const iconHits = new Map<string, number[]>();
const previewHits = new Map<string, number[]>();

export function registerMetricsRoute(api: Hono<any>) {
  api.get("/metrics", (c) => {
    if (!metricsAllowed(c.req.header("authorization"))) return c.json({ error: refusalText(c, "Metrics are off, or the token is wrong.") }, 401);
    return c.body(prometheusText(usageMetrics(null)), 200, { "content-type": "text/plain; version=0.0.4; charset=utf-8", "cache-control": "no-store" });
  });
}

export function registerChatPlusRoutes(api: Hono<any>, ownBot: (c: Context) => BotRecord) {
  const user = (c: Context) => c.get("user") as UserRecord;
  registerCatalogueRoutes(api); // « Catalogue de bots et compétences » (botcatalogue.ts)

  api.post("/bots/:id/polls", async (c) => {
    const chat = ownBot(c);
    const u = user(c);
    const b = await body(c);
    const thread = Number.isInteger(b.thread) ? Number(b.thread) : 0;
    let card;
    try { card = polls.create(chat, `user:${u.id}`, b, thread); } catch (e) { return fail(400, (e as Error).message); }
    // The bots are asked to vote as a message from the owner (never as an instruction from outside).
    const ask = `(The user posted a poll. Vote with poll_vote, then say your choice in one short line.)\n${pollText(card)}`;
    if (chat.kind === "room") dispatchToRoom(chat, u, ask, null, 0, false, thread);
    else submitUserMessage(chat, ask, false, [], undefined, thread);
    return c.json({ poll: card });
  });
  api.post("/polls/:pollId/vote", async (c) => {
    const u = user(c);
    const b = await body(c);
    const r = polls.vote(u.id, c.req.param("pollId"), { by: `user:${u.id}`, name: u.name || u.email, choices: (Array.isArray(b.choices) ? b.choices : []).map(Number) });
    if ("error" in r) return fail(r.error === "No such poll." ? 404 : 400, r.error);
    return c.json({ poll: r });
  });
  api.post("/polls/:pollId/close", (c) => { const r = polls.close(user(c).id, c.req.param("pollId")); return r ? c.json({ poll: r }) : fail(404, "No such poll."); });

  api.post("/bots/:id/cards/:seq/pin", (c) => {
    const bot = ownBot(c);
    try { return c.json({ pins: dashboard.pin(user(c).id, bot.id, Number(c.req.param("seq"))) }); } catch (e) { return fail(400, (e as Error).message); }
  });
  api.get("/dashboard/pins", (c) => c.json({ pins: dashboard.list(user(c).id) }));
  api.delete("/dashboard/pins/:id", (c) => (dashboard.unpin(user(c).id, c.req.param("id")) ? c.json({ pins: dashboard.list(user(c).id) }) : fail(404, "No such pin.")));
  api.post("/dashboard/pins/:id/move", async (c) => {
    const uid = user(c).id, id = c.req.param("id");
    if (!dashboard.list(uid).some((p) => p.id === id)) return fail(404, "No such pin.");
    return c.json({ pins: dashboard.move(uid, id, (await body(c)).dir === -1 ? -1 : 1) });
  });

  api.get("/dashboard/cards", (c) => c.json({ cards: botCards.list(user(c).id) }));
  api.delete("/dashboard/cards/:id", (c) => (botCards.removeById(user(c).id, c.req.param("id")) ? c.json({ cards: botCards.list(user(c).id) }) : fail(404, "That dashboard card does not exist.")));

  api.get("/link-preview", async (c) => {
    const u = user(c);
    const t = Date.now();
    const hits = (previewHits.get(u.id) ?? []).filter((x) => t - x < 60_000);
    if (hits.length >= 60) return c.json({ preview: null, problem: "too many previews this minute" }, 429);
    hits.push(t); previewHits.set(u.id, hits);
    return c.json(await linkPreview(String(c.req.query("url") ?? "")));
  });
  // Source pills (favicon.ts): a site's icon read by the server, never by the browser; 120 a minute per account.
  api.get("/favicon", async (c) => {
    const u = user(c), t = Date.now(), host = faviconHost(c.req.query("host"));
    const hits = (iconHits.get(u.id) ?? []).filter((x) => t - x < 60_000);
    if (!host || hits.length >= 120) return c.body(null, host ? 429 : 400);
    hits.push(t); iconHits.set(u.id, hits);
    const icon = await favicon(host);
    if (!icon) return c.body(null, 204, { "cache-control": "private, max-age=21600" });
    return c.body(icon.bytes as unknown as ArrayBuffer, 200, { "content-type": icon.type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" });
  });
  api.get("/bots/:id/app-events", (c) => { const bot = ownBot(c); return c.json({ events: appEventsFor(user(c).id, bot.id) }); });
  api.get("/usage-metrics", (c) => c.json({ metrics: usageMetrics(user(c).id) }));
}
