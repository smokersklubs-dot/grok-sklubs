import type { Context, Hono } from "hono";
import { groupSinkFor, groups, type GroupRecord } from "./channelgroups.js";
import { CHANNEL_LABEL } from "./channeltext.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { pushLater } from "./push.js";
import { body, fail } from "./routeinput.js";
import type { RowBody } from "./shared.js";
import { checkShare, findingsText } from "./sharecheck.js";
import type { AudienceHoldStatus, AudienceNoticeAction, ShareFinding } from "./sharechecktypes.js";
import { audit, bots, newId, now, rows, users, type BotRecord } from "./store.js";

/**
 * Spec 09, V1-062 — « vérifier l'audience avant de poster dans un canal ».
 *
 * In a group chat (a Slack channel, a Discord server channel, a Telegram group: channelgroups.ts) everyone reads what the
 * bot posts. Right before a reply of the bot (channelrelay.ts) or a routine's result (routinedelivery.ts) is posted
 * there, sharecheck.ts looks for what must not reach that audience: a secret or a vault value, the bot's private memory
 * or a person's private preference quoted word for word, words from a private conversation (the owner's chat, a person's
 * private thread, an outside contact's thread), contact details or numbers the group did not give itself, an internal
 * cost, something marked internal. Nothing found: it is posted as before. Something found: nothing is posted yet —
 *  - the group is told, at most once every 10 minutes, that the bot checks its answer with its owner;
 *  - the owner gets a notice in the bot's chat (and on their phone) with the original and the safe version, and chooses:
 *    post the safe version, post the original anyway, edit it and post that, or post nothing. Never a dead end: the
 *    choice stays open (it survives a restart: table audience_holds, migration 038), and the work is never lost.
 * Deterministic and free (no model call): the owner's choice is the review.
 *
 *   POST /bots/:id/audience-holds/:hid  { choice: "safe" | "original" | "edited" | "drop", text? } → { status }
 */

interface HoldRow { id: string; bot_id: string; group_id: string; source: string; original: string; safe: string; findings: string; status: string; notice_gen: number | null; notice_seq: number | null }

/** What the group already said (its own messages: not private when repeated), and what was said elsewhere, privately. */
function groupContext(bot: BotRecord, g: GroupRecord) {
  const fresh = bots.byId(bot.id) ?? bot;
  const said = (r: { body: string; thread: number }) => { try { const b = JSON.parse(r.body) as RowBody; return b.kind === "message" && b.role === "user" ? b.text : ""; } catch { return ""; } };
  const own = g.threadSeq && g.threadGen === fresh.generation
    ? q.all<{ body: string; thread: number }>("SELECT body, thread FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND kind = 'message' ORDER BY seq DESC LIMIT 200", bot.id, fresh.generation, g.threadSeq).map(said).filter(Boolean)
    : [];
  const elsewhere = q.all<{ body: string; thread: number }>("SELECT body, thread FROM rows WHERE bot_id = ? AND generation = ? AND kind = 'message' AND thread != ? ORDER BY seq DESC LIMIT 300", bot.id, fresh.generation, g.threadSeq ?? -1).map(said).filter(Boolean);
  return { known: [g.name, ...own], privateTexts: elsewhere };
}

const told = new Map<string, number>();
const toldRecently = (key: string) => { const t = Date.now(); if ((told.get(key) ?? 0) > t - 10 * 60_000) return true; told.set(key, t); if (told.size > 2000) told.delete(told.keys().next().value!); return false; };

const placeOf = (g: GroupRecord) => `${g.name} (${CHANNEL_LABEL[g.channel]})`;

/**
 * Posts `text` in the group through `send`, unless the check finds something: then it is held for the owner. Never throws
 * for a hold; a failing `send` throws as before (the callers keep their own handling).
 */
export async function guardGroupPost(bot: BotRecord, g: GroupRecord, text: string, send: (t: string) => Promise<void>, source: "reply" | "routine" = "reply"): Promise<"sent" | "held"> {
  const loc = users.localeOf(bot.userId);
  const ctx = groupContext(bot, g);
  const check = checkShare(text, { userId: bot.userId, botId: bot.id, locale: loc, audience: "group", known: ctx.known, privateTexts: ctx.privateTexts });
  if (!check.findings.length) { await send(text); return "sent"; }
  const id = newId("aud");
  q.run("INSERT INTO audience_holds (id, bot_id, group_id, source, original, safe, findings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, bot.id, g.id, source, text, check.safe, JSON.stringify(check.findings), now());
  const what = findingsText(loc, check.findings);
  const notice = tr(loc, "{bot} held back a message for the group “{group}” on {channel}: it may show {what}. Choose what to post.", { bot: bot.name, group: g.name, channel: CHANNEL_LABEL[g.channel], what });
  const action: AudienceNoticeAction = { kind: "audience", holdId: id, status: "pending", place: placeOf(g), findings: check.findings, original: text, safe: check.safe };
  const row = rows.append(bots.byId(bot.id) ?? bot, { kind: "notice", tone: "warn", text: notice, action });
  q.run("UPDATE audience_holds SET notice_gen = ?, notice_seq = ? WHERE id = ?", row.generation, row.seq, id);
  audit(bot.userId, "channel", `${bot.name}: message for ${CHANNEL_LABEL[g.channel]} group "${g.name}" held for the owner (${check.findings.map((f) => f.kind).join(", ")})`, bot.id);
  pushLater(bot.userId, { kind: "needs", title: bot.name, body: notice, botId: bot.id });
  if (!toldRecently(g.id)) { try { await send(tr(loc, "⏳ {bot} checks this answer with its owner before posting it.", { bot: bot.name })); } catch (err) { console.error("[audience]", (err as Error).message); } }
  return "held";
}

export type HoldChoice = "safe" | "original" | "edited" | "drop";
const STATUS: Record<HoldChoice, AudienceHoldStatus> = { safe: "safe", original: "original", edited: "edited", drop: "dropped" };

/** The owner's choice on a held message. Throws a refusal (English key, translated by the route) when it cannot be done. */
export async function decideHold(bot: BotRecord, holdId: string, choice: unknown, edited?: unknown): Promise<AudienceHoldStatus> {
  if (choice !== "safe" && choice !== "original" && choice !== "edited" && choice !== "drop") return fail(400, "Choose what to post.");
  const h = q.get<HoldRow>("SELECT * FROM audience_holds WHERE id = ? AND bot_id = ?", holdId, bot.id);
  if (!h) return fail(404, "This held message no longer exists.");
  if (h.status !== "pending") return fail(409, "This message was already posted or set aside.");
  let posted = "";
  if (choice !== "drop") {
    const text = choice === "safe" ? h.safe : choice === "original" ? h.original : String(edited ?? "").trim();
    if (!text.trim()) return fail(400, "Write the text to post first.");
    if (text.length > 20_000) return fail(400, "This message is too long to post (20,000 characters at most).");
    const g = groups.byId(bot.id, h.group_id);
    if (!g || g.status !== "allowed") return fail(409, "This group is no longer turned on: nothing can be posted there.");
    const sink = groupSinkFor(bot, g);
    if (!sink) return fail(409, "This channel is no longer connected.");
    // Claimed before the send, so a double click never posts twice; given back when the service refuses.
    if (!Number(q.run("UPDATE audience_holds SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'", STATUS[choice], now(), h.id).changes)) return fail(409, "This message was already posted or set aside.");
    try { await sink.text(text); } catch (err) {
      q.run("UPDATE audience_holds SET status = 'pending', decided_at = NULL WHERE id = ?", h.id);
      console.error("[audience post]", (err as Error).message);
      return fail(409, "The message could not be posted. Try again in a moment.");
    }
    posted = `${CHANNEL_LABEL[g.channel]} group "${g.name}"`;
  } else if (!Number(q.run("UPDATE audience_holds SET status = 'dropped', decided_at = ? WHERE id = ? AND status = 'pending'", now(), h.id).changes)) return fail(409, "This message was already posted or set aside.");
  const status = STATUS[choice];
  const fresh = bots.byId(bot.id) ?? bot;
  if (h.notice_seq && h.notice_gen === fresh.generation) {
    const r = rows.get(bot.id, h.notice_gen, h.notice_seq);
    if (r && r.body.kind === "notice" && r.body.action?.kind === "audience") rows.rewrite(fresh, h.notice_gen, h.notice_seq, { ...r.body, action: { ...r.body.action, status } });
  }
  audit(bot.userId, "channel", choice === "drop" ? `${bot.name}: held group message set aside by the owner` : `${bot.name}: held message posted to ${posted} (${choice === "safe" ? "safe version" : choice === "original" ? "original, by the owner's choice" : "edited by the owner"}, ${(JSON.parse(h.findings) as ShareFinding[]).map((f) => f.kind).join(", ")})`, bot.id);
  return status;
}

/** Owner only, through the same ownAgent check as the channel routes. */
export function registerAudienceRoutes(api: Hono<any>, ownAgent: (c: Context) => BotRecord) {
  api.post("/bots/:id/audience-holds/:hid", async (c) => {
    const bot = ownAgent(c);
    const b = await body(c);
    return c.json({ status: await decideHold(bot, c.req.param("hid") ?? "", b.choice, b.text) });
  });
}
