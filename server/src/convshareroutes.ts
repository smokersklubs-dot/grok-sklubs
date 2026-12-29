import type { Context, Hono } from "hono";
import { interrupt, runningThreads, submitUserMessage } from "./agent/loop.js";
import { emit } from "./bus.js";
import { ConvError, listConversations } from "./convs.js";
import { archiveConversation, convShareHeld, createShare, deleteConversation, eraseHistory, listShares, revokeShare, sharedConversation, sharedPage } from "./convshare.js";
import { holdAndOffer, screen as screenSecrets } from "./pastedsecrets.js";
import { archiveThread, deleteThread, listThreads, markThread, renameThread, undeleteThread, searchThreads } from "./threadmeta.js";
import { body as json, fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import { pickLocale } from "./lang/index.js";
import { bots, rows, type BotRecord, type UserRecord } from "./store.js";
import { MAX_PARALLEL_TASKS, laneCap } from "./agent/lanes.js";
import { MAX_MESSAGE_CHARS, MESSAGE_TOO_LONG } from "./clientshared/messagelimit.js";

type E = { Variables: { user: UserRecord } };
const guard = <T>(c: Context<E>, run: () => T): T => {
  try { return run(); } catch (err) { if (err instanceof ConvError) return fail(err.status, tr(c.get("user").locale, err.message)); throw err; }
};

/**
 * One conversation by hand (convshare.ts): delete, archive, share read-only; and a second conversation of the SAME bot
 * beside the first, both running (sweep reports Timon T29 / Agent Zero « deux conversations côte à côte »).
 *
 * « Nouvelle conversation à côté » (POST /bots/:id/parallel): the owner's first words go in the main chat as a message
 * the bot answers in the thread under it — its own lane (agent/lanes.ts), so it runs beside the main chat, up to the
 * bot's 3 tasks at once (a 4th waits for a free one; a subscription tool or an entry plan: one at a time, as always).
 * The web app shows that thread in a column beside the chat (SideChat.tsx « botId~seq »). Owner only.
 */
export function registerConvShareRoutes(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord, ownAgent: (c: Context<E>) => BotRecord) {
  api.delete("/bots/:id/conversations/:gen", (c) => {
    const bot = ownBot(c);
    const gone = guard(c, () => deleteConversation(bot, Number(c.req.param("gen"))));
    return c.json({ deleted: gone, conversations: listConversations(bot) });
  });
  /** OBT-076 (threadmeta.ts): the threads of the open conversation; rename, archive, delete (with a short undo) one of them. */
  api.get("/bots/:id/threads", (c) => { const bot = ownBot(c), find = c.req.query("q"); return c.json({ threads: find !== undefined ? searchThreads(bot, find) : listThreads(bot, c.req.query("archived") === "1") }); }); // ?q= : OBT-085, by name or content
  api.patch("/bots/:id/threads/:seq", async (c) => {
    const bot = ownBot(c), b = await json(c), seq = Number(c.req.param("seq"));
    guard(c, () => { if (typeof b.title === "string") renameThread(bot, seq, b.title); if (typeof b.archived === "boolean") archiveThread(bot, seq, b.archived); });
    return c.json({ ok: true, threads: listThreads(bot, c.req.query("archived") === "1") });
  });
  api.delete("/bots/:id/threads/:seq", (c) => {
    const bot = ownBot(c), seq = Number(c.req.param("seq"));
    return c.json({ ok: true, undoUntil: guard(c, () => deleteThread(bot, seq, runningThreads(bot.id).includes(seq))) });
  });
  /** OBT-087: a thread is marked read (opening it does) or unread. The bot's own count is not touched. */
  for (const what of ["read", "unread"] as const) api.post(`/bots/:id/threads/:seq/${what}`, (c) => {
    const bot = ownBot(c);
    guard(c, () => markThread(bot, Number(c.req.param("seq")), what === "read"));
    bots.announce(bot);
    return c.json({ ok: true, threadUnread: !!bots.byId(bot.id)?.threadUnread });
  });
  api.post("/bots/:id/threads/:seq/undelete", (c) => {
    const bot = ownBot(c);
    if (!undeleteThread(bot, Number(c.req.param("seq")))) return fail(409, "Too late: this thread is already deleted.");
    return c.json({ ok: true });
  });
  /** « Tout effacer » (OBT-052): every conversation, and the bot's files when asked. `confirm` must be the bot's name. */
  api.post("/bots/:id/erase-history", async (c) => {
    const bot = ownBot(c), b = await json(c);
    if (String(b.confirm ?? "").trim().toLowerCase() !== bot.name.trim().toLowerCase()) return fail(400, "Type the bot's name to confirm.");
    interrupt(bot.id);
    const erased = eraseHistory(bot, b.files === true);
    const generation = bots.resetConversation(bot.id);
    emit(bot.userId, { type: "reset", botId: bot.id, generation });
    bots.announce(bot);
    return c.json({ erased, generation });
  });
  api.post("/bots/:id/conversations/:gen/archive", async (c) => {
    const bot = ownBot(c);
    const on = (await json(c)).archived !== false;
    guard(c, () => archiveConversation(bot, Number(c.req.param("gen")), on));
    return c.json({ conversations: listConversations(bot, { archived: !on }) });
  });
  api.post("/bots/:id/conversations/:gen/shares", async (c) => {
    const bot = ownBot(c);
    const days = (await json(c)).days;
    const share = guard(c, () => createShare(bot, Number(c.req.param("gen")), days));
    return c.json({ share, shares: listShares(bot) });
  });
  api.get("/bots/:id/conversation-shares", (c) => c.json({ shares: listShares(ownBot(c)) }));
  api.delete("/bots/:id/conversation-shares/:shareId", (c) => {
    const bot = ownBot(c);
    if (!revokeShare(bot, c.req.param("shareId"))) fail(404, tr(c.get("user").locale, "That share link does not exist."));
    return c.json({ shares: listShares(bot) });
  });

  api.post("/bots/:id/parallel", async (c) => {
    const bot = ownAgent(c);
    const user = c.get("user");
    const screened = screenSecrets(String((await json(c)).text ?? "").trim(), user.locale);
    const text = screened.text;
    if (!text) fail(400, tr(user.locale, "Write a message first."));
    if (text.length > MAX_MESSAGE_CHARS) fail(413, tr(user.locale, MESSAGE_TOO_LONG));
    const row = rows.append(bot, { kind: "message", role: "user", text }, 0);
    if (screened.secrets.length) holdAndOffer(bot, user.id, screened.secrets, row.seq);
    submitUserMessage(bot, text, false, [], undefined, row.seq);
    return c.json({ row, thread: row.seq, lanes: { cap: laneCap(bot.id), max: MAX_PARALLEL_TASKS, running: runningThreads(bot.id).length } });
  });
}

/** Public (before the session check): the read-only page of a shared conversation, by its secret token only. */
export function registerConvSharePublic(api: Hono<any>) {
  api.get("/conv-share/:token", (c) => {
    const conv = sharedConversation(String(c.req.param("token") ?? ""));
    return c.body(sharedPage(conv, pickLocale(undefined, c.req.header("accept-language"))), conv ? 200 : convShareHeld(String(c.req.param("token") ?? "")) ? 410 : 404, {
      "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
    });
  });
}
