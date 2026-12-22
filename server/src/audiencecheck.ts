import type { Context, Hono } from "hono";
import { outsidePrompt, outsiderOf } from "./agent/outsiders.js";
import { contactById, contactSinkFor, type ContactRecord } from "./channelaccess.js";
import { groupSinkFor, groups, type GroupRecord } from "./channelgroups.js";
import { CHANNEL_LABEL } from "./channeltext.js";
import type { ContactChannel } from "./channeltypes.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { pushLater } from "./push.js";
import { body, fail } from "./routeinput.js";
import type { RowBody } from "./shared.js";
import { checkShare, findingsText, isHigh, shareChecker, words, type ShareCheck } from "./sharecheck.js";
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
 * The same check covers a private reply to an approved person (channelrelay.ts) and what is read out to the person on a
 * phone call (telephony/phoneline.ts). There, like for an email to someone outside (agent/sharegate.ts), only the private
 * kinds hold it: a secret, a vault value, a card or account number, a line of memory, words from another conversation —
 * and the owner's own address. A price, a public phone number or an address found on the web go through. What the owner
 * wrote for the bot's conversations with people outside (its instructions, brand, validated facts) is not private there.
 *
 *   POST /bots/:id/audience-holds/:hid  { choice: "safe" | "original" | "edited" | "drop", text? } → { status }
 */

interface HoldRow { id: string; bot_id: string; group_id: string; source: string; original: string; safe: string; findings: string; status: string; notice_gen: number | null; notice_seq: number | null }

/** Where a reply goes: a group, or one approved person. `id`: what audience_holds.group_id keeps (a group's id or a contact's). */
interface Place { id: string; name: string; channel: ContactChannel; threadSeq: number | null; threadGen: number | null; group: boolean }
const groupPlace = (g: GroupRecord): Place => ({ id: g.id, name: g.name, channel: g.channel, threadSeq: g.threadSeq, threadGen: g.threadGen, group: true });
const contactPlace = (c: ContactRecord): Place => ({ id: c.id, name: c.name, channel: c.channel, threadSeq: c.threadSeq, threadGen: c.threadGen, group: false });

/** What was already said there (its own messages: not private when repeated), and what was said elsewhere, privately. */
function placeContext(bot: BotRecord, g: Pick<Place, "name" | "threadSeq" | "threadGen">) {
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

const placeOf = (g: Place) => `${g.name} (${CHANNEL_LABEL[g.channel]})`;

/** A private message without the parts `toSay` holds too (4 words in a row at least): what the owner wrote around them stays private. */
function besides(text: string, toSay: string): string[] {
  const w = words(text), t = ` ${words(toSay).join(" ")} `, RUN = 4, shared = new Set<number>();
  for (let i = 0; i + RUN <= w.length; i++) if (t.includes(` ${w.slice(i, i + RUN).join(" ")} `)) for (let k = 0; k < RUN; k++) shared.add(i + k);
  return w.map((x, i) => (shared.has(i) ? "\n" : x)).join(" ").split("\n").filter((x) => x.trim());
}

/** The check of what one person outside reads or hears in this thread, and whether it holds the reply (see the header). */
function personChecker(bot: BotRecord, g: Pick<Place, "name" | "threadSeq" | "threadGen">, toSay = ""): (text: string) => ShareCheck & { held: boolean } {
  const owner = users.byId(bot.userId), who = outsiderOf(bot, g.threadSeq ?? 0), ctx = placeContext(bot, g);
  const known = [...ctx.known, toSay, owner && who ? outsidePrompt(bot, owner, who) : ""];
  const check = shareChecker({ userId: bot.userId, botId: bot.id, locale: users.localeOf(bot.userId), audience: "external", known, privateTexts: toSay ? ctx.privateTexts.flatMap((x) => besides(x, toSay)) : ctx.privateTexts });
  const mail = owner?.email.toLowerCase() ?? "";
  const mailToo = !!mail && !known.join("\n").toLowerCase().includes(mail);
  return (text) => { const c = check(text); return { ...c, held: isHigh(c.findings) || (mailToo && text.toLowerCase().includes(mail)) }; };
}
/**
 * What is read out on a phone call, checked as it is written: what must not be said, in words, or null (telephony/phoneline.ts).
 * `purpose`: why the bot is calling, as the owner approved it on the call's card: it is there to be said, even in their own words.
 */
export function phoneChecker(bot: BotRecord, thread: number, peer: string, purpose = ""): (text: string) => string | null {
  const check = personChecker(bot, { name: peer, threadSeq: thread, threadGen: bot.generation }, purpose);
  return (text) => { const c = check(text); return c.held ? findingsText(users.localeOf(bot.userId), c.findings) : null; };
}

/**
 * Posts `text` in the group through `send`, unless the check finds something: then it is held for the owner. Never throws
 * for a hold; a failing `send` throws as before (the callers keep their own handling).
 */
export async function guardGroupPost(bot: BotRecord, g: GroupRecord, text: string, send: (t: string) => Promise<void>, source: "reply" | "routine" = "reply"): Promise<"sent" | "held"> {
  const ctx = placeContext(bot, g);
  const check = checkShare(text, { userId: bot.userId, botId: bot.id, locale: users.localeOf(bot.userId), audience: "group", known: ctx.known, privateTexts: ctx.privateTexts });
  if (!check.findings.length) { await send(text); return "sent"; }
  return hold(bot, groupPlace(g), text, check, send, source);
}
/** The same for a private reply to an approved person. */
export async function guardContactPost(bot: BotRecord, c: ContactRecord, text: string, send: (t: string) => Promise<void>): Promise<"sent" | "held"> {
  const check = personChecker(bot, c)(text);
  if (!check.held) { await send(text); return "sent"; }
  return hold(bot, contactPlace(c), text, check, send, "reply");
}

async function hold(bot: BotRecord, g: Place, text: string, check: ShareCheck, send: (t: string) => Promise<void>, source: "reply" | "routine"): Promise<"held"> {
  const loc = users.localeOf(bot.userId);
  const id = newId("aud");
  q.run("INSERT INTO audience_holds (id, bot_id, group_id, source, original, safe, findings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, bot.id, g.id, source, text, check.safe, JSON.stringify(check.findings), now());
  const what = findingsText(loc, check.findings);
  const notice = tr(loc, g.group ? "{bot} held back a message for the group “{group}” on {channel}: it may show {what}. Choose what to post." : "{bot} held back a message for {group} on {channel}: it may show {what}. Choose what to post.", { bot: bot.name, group: g.name, channel: CHANNEL_LABEL[g.channel], what });
  const action: AudienceNoticeAction = { kind: "audience", holdId: id, status: "pending", place: placeOf(g), findings: check.findings, original: text, safe: check.safe };
  const row = rows.append(bots.byId(bot.id) ?? bot, { kind: "notice", tone: "warn", text: notice, action });
  q.run("UPDATE audience_holds SET notice_gen = ?, notice_seq = ? WHERE id = ?", row.generation, row.seq, id);
  audit(bot.userId, "channel", `${bot.name}: message for ${CHANNEL_LABEL[g.channel]} ${g.group ? "group" : "contact"} "${g.name}" held for the owner (${check.findings.map((f) => f.kind).join(", ")})`, bot.id);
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
    const g = groups.byId(bot.id, h.group_id), person = g ? null : contactById(bot.id, h.group_id);
    if (person ? person.status !== "allowed" : h.group_id.startsWith("ctc_")) return fail(409, "This person is no longer approved: nothing can be sent to them.");
    if (!person && (!g || g.status !== "allowed")) return fail(409, "This group is no longer turned on: nothing can be posted there.");
    const sink = person ? contactSinkFor(bot, person) : groupSinkFor(bot, g!);
    if (!sink) return fail(409, "This channel is no longer connected.");
    // Claimed before the send, so a double click never posts twice; given back when the service refuses.
    if (!Number(q.run("UPDATE audience_holds SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'", STATUS[choice], now(), h.id).changes)) return fail(409, "This message was already posted or set aside.");
    try { await sink.text(text); } catch (err) {
      q.run("UPDATE audience_holds SET status = 'pending', decided_at = NULL WHERE id = ?", h.id);
      console.error("[audience post]", (err as Error).message);
      return fail(409, "The message could not be posted. Try again in a moment.");
    }
    posted = person ? `${CHANNEL_LABEL[person.channel]} contact "${person.name}"` : `${CHANNEL_LABEL[g!.channel]} group "${g!.name}"`;
  } else if (!Number(q.run("UPDATE audience_holds SET status = 'dropped', decided_at = ? WHERE id = ? AND status = 'pending'", now(), h.id).changes)) return fail(409, "This message was already posted or set aside.");
  const status = STATUS[choice];
  const fresh = bots.byId(bot.id) ?? bot;
  if (h.notice_seq && h.notice_gen === fresh.generation) {
    const r = rows.get(bot.id, h.notice_gen, h.notice_seq);
    if (r && r.body.kind === "notice" && r.body.action?.kind === "audience") rows.rewrite(fresh, h.notice_gen, h.notice_seq, { ...r.body, action: { ...r.body.action, status } });
  }
  audit(bot.userId, "channel", choice === "drop" ? `${bot.name}: held message set aside by the owner` : `${bot.name}: held message posted to ${posted} (${choice === "safe" ? "safe version" : choice === "original" ? "original, by the owner's choice" : "edited by the owner"}, ${(JSON.parse(h.findings) as ShareFinding[]).map((f) => f.kind).join(", ")})`, bot.id);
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
