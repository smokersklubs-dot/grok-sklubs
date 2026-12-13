import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { isPaused, submitMemberMessage } from "./agent/loop.js";
import { scrubHandoff } from "./agent/handoffscrub.js";
import { access } from "./channelaccess.js";
import { groupSinkFor, groups, setGroupHint, type GroupRecord } from "./channelgroups.js";
import { guardGroupPost } from "./audiencecheck.js";
import { channelStore } from "./channelstore.js";
import { CHANNEL_LABEL } from "./channeltext.js";
import type { ChannelMention, GroupRelayView, MentionKind, RelayChain, RelayHop, RelayStatus } from "./channelhandofftypes.js";
import { RELAY_LIMITS } from "./channelhandofftypes.js";
import { body, fail } from "./routeinput.js";
import type { RowBody } from "./shared.js";
import { audit, bots, clip, newId, now, rows, users, type BotRecord, type UserRecord } from "./store.js";

/**
 * Spec 09, V1-013 — a bot hands off to another bot (and calls a group of people) in a Slack or Discord thread.
 *
 * In a Slack channel or a Discord server channel where several bots of the same owner are turned on (channelgroups.ts:
 * one group per bot), a bot answering there may hand the request to one of those other bots (tool channel_handoff):
 *  - the hand-off is posted, visibly, in the thread by the first bot (« Léa passe la main à @Marc : … »), after the same
 *    audience check as any group post (audiencecheck.ts guardGroupPost);
 *  - the other bot never learns of it by reading Slack or Discord (bot messages stay ignored there: slack.ts, discord.ts):
 *    Sklubot itself records the hand-off (table channel_handoffs) and gives the other bot the request in its own group
 *    thread, with who asked what and the note; its reply goes back to the same Slack thread (or as an answer to the same
 *    Discord message);
 *  - loop safety, all decided from what the server recorded, never from text anyone could write: a chain only continues
 *    from a hand-off row Sklubot appended itself (row_gen / row_seq); at most 3 hand-offs per chain; never back to a bot
 *    already in the chain (a new chain only starts from a person's message); at most 6 hand-offs per 10 minutes in one
 *    channel;
 *  - the request stays the person's: the other bot gets it as that person's message (a member's: a careful turn, every
 *    action asks the owner privately, never an approval from the group), and only if that person may talk to it there
 *    (its group's "who" setting).
 * A bot may also mention a named group of people in the thread (tool channel_mention), to ask for a decision: only the
 * groups its owner named in the settings for that channel (a Slack user group or a list of users, a Discord role or a
 * list of users). Sklubot does not ask Slack for usergroups:read, so it never lists user groups: the owner pastes the id.
 * Formats (official docs only):
 *  - Slack: « <!subteam^ID> » for a user group, « <@U…> » for a user
 *    (https://docs.slack.dev/messaging/formatting-message-text#mentioning-groups, #mentioning-users); listing groups
 *    would need usergroups.list with the usergroups:read scope (https://docs.slack.dev/reference/methods/usergroups.list).
 *  - Discord: « <@&ROLE_ID> » for a role, « <@USER_ID> » for a user (https://discord.com/developers/docs/reference#message-formatting);
 *    they notify only when the message's allowed_mentions lists them (roles / users, at most 100 each, never together
 *    with parse), and a role only when it is mentionable or the bot has MENTION_EVERYONE
 *    (https://discord.com/developers/docs/resources/message#allowed-mentions-object).
 *
 *   GET    /bots/:id/channel-groups/:gid/relays          → { relays, mentions }
 *   POST   /bots/:id/channel-groups/:gid/mentions        { name, kind, ids } → { relays, mentions }
 *   DELETE /bots/:id/channel-groups/:gid/mentions/:mid   → { relays, mentions }
 */

q.run(`CREATE TABLE IF NOT EXISTS channel_handoffs (
  id TEXT PRIMARY KEY, chain_id TEXT NOT NULL, hop INTEGER NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL, chat_id TEXT NOT NULL, from_bot TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  to_bot TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, asker_id TEXT NOT NULL, asker_name TEXT NOT NULL, ask TEXT NOT NULL,
  note TEXT NOT NULL, status TEXT NOT NULL, result TEXT, row_gen INTEGER, row_seq INTEGER, created_at INTEGER NOT NULL, answered_at INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS channel_handoffs_chat ON channel_handoffs(user_id, channel, chat_id, created_at)");
q.run("CREATE INDEX IF NOT EXISTS channel_handoffs_to ON channel_handoffs(to_bot, row_gen, row_seq)");
q.run(`CREATE TABLE IF NOT EXISTS channel_mentions (
  id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, group_id TEXT NOT NULL REFERENCES channel_groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL, kind TEXT NOT NULL, ids TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (group_id, name))`);

interface HandoffRow {
  id: string; chain_id: string; hop: number; user_id: string; channel: string; chat_id: string; from_bot: string; to_bot: string;
  asker_id: string; asker_name: string; ask: string; note: string; status: string; result: string | null; row_gen: number | null; row_seq: number | null;
  created_at: number; answered_at: number | null;
}
interface MentionRow { id: string; bot_id: string; group_id: string; name: string; kind: string; ids: string }

const RELAY_CHANNELS = new Set(["slack", "discord"]);
const WINDOW_MS = 10 * 60_000;

/** The group of the conversation a turn answers in, when it is a Slack or Discord group that is turned on. */
function groupOfTurn(bot: BotRecord, thread: number | undefined): GroupRecord | null {
  if (!thread) return null;
  const fresh = bots.byId(bot.id) ?? bot;
  const g = groups.byThread(fresh.id, fresh.generation, thread);
  return g && RELAY_CHANNELS.has(g.channel) ? g : null;
}

/** The owner's other bots turned on in the same channel, with their group there. */
function peersOf(bot: BotRecord, g: GroupRecord): { bot: BotRecord; group: GroupRecord }[] {
  const ids = q.all<{ id: string; bot_id: string }>("SELECT id, bot_id FROM channel_groups WHERE channel = ? AND chat_id = ? AND status = 'allowed' AND bot_id != ?", g.channel, g.chatId, bot.id);
  const out: { bot: BotRecord; group: GroupRecord }[] = [];
  for (const r of ids) {
    const b = bots.byId(r.bot_id);
    const pg = groups.byId(r.bot_id, r.id);
    if (b && pg && b.kind === "agent" && b.userId === bot.userId && !b.hidden && !b.parentId) out.push({ bot: b, group: pg });
  }
  return out;
}

const mentionsOf = (groupId: string): ChannelMention[] =>
  q.all<MentionRow>("SELECT * FROM channel_mentions WHERE group_id = ? ORDER BY name COLLATE NOCASE", groupId).map((r) => ({ id: r.id, name: r.name, kind: r.kind === "people" ? "people" : "group", ids: JSON.parse(r.ids) as string[] }));

// What the bot is told about the channel on each message there (channelgroups.ts, appended to the speaker's role).

/** The latest message from someone in a bot's group thread, and the hand-off Sklubot recorded for it, if it was one. */
function lastAsk(bot: BotRecord, g: GroupRecord): { seq: number; text: string; originId: string; originName: string; handoff: HandoffRow | null } | null {
  const fresh = bots.byId(bot.id) ?? bot;
  if (!g.threadSeq || g.threadGen !== fresh.generation) return null;
  const recent = q.all<{ seq: number; body: string }>("SELECT seq, body FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND kind = 'message' ORDER BY seq DESC LIMIT 40", fresh.id, fresh.generation, g.threadSeq);
  for (const r of recent) {
    let b: RowBody;
    try { b = JSON.parse(r.body) as RowBody; } catch { continue; }
    if (b.kind !== "message" || b.role !== "user" || b.origin?.kind !== "member") continue;
    const handoff = q.get<HandoffRow>("SELECT * FROM channel_handoffs WHERE to_bot = ? AND row_gen = ? AND row_seq = ?", fresh.id, fresh.generation, r.seq) ?? null;
    return { seq: r.seq, text: b.text, originId: b.origin.id, originName: b.origin.name, handoff };
  }
  return null;
}

/** May this person make `to` speak in its group there (owner linked on that service, "everyone", or on its allow-list)? */
function mayTalkTo(to: BotRecord, gTo: GroupRecord, senderId: string): boolean {
  if (gTo.who === "everyone") return true;
  const owner = channelStore.info<{ ownerId?: string | null }>(to.id, gTo.channel as "slack" | "discord")?.ownerId;
  return (!!owner && owner === senderId) || access.isAllowed(to.id, gTo.channel, senderId);
}

const chainBots = (chainId: string) => new Set(q.all<{ from_bot: string; to_bot: string }>("SELECT from_bot, to_bot FROM channel_handoffs WHERE chain_id = ?", chainId).flatMap((r) => [r.from_bot, r.to_bot]));
const err = (content: string, endTurn = false) => ({ content, isError: true, ...(endTurn ? { endTurn } : {}) });

export interface HandoffCall { bot: BotRecord; user: UserRecord; thread?: number }

/** channel_handoff: see the header. Returns the tool's output (errors are for the model, in English). */
export async function handOff(c: HandoffCall, toName: unknown, message: unknown): Promise<{ content: string; isError?: boolean; endTurn?: boolean; summary?: string }> {
  const g = groupOfTurn(c.bot, c.thread);
  if (!g) return err("This only works while you answer in a Slack channel or a Discord server channel your owner turned on.");
  const peers = peersOf(c.bot, g);
  const name = String(toName ?? "").replace(/^@/, "").trim().toLowerCase();
  const peer = peers.find((p) => p.bot.name.toLowerCase() === name);
  if (!peer) return err(peers.length ? `No bot of your owner called "${toName}" is turned on in this channel. Those that are: ${peers.map((p) => p.bot.name).join(", ")}.` : "No other bot of your owner is turned on in this channel: answer yourself.");
  const to = peer.bot, gTo = peer.group;
  if (isPaused(to)) return err(`${to.name} is paused and cannot take it now.`);
  const ask = lastAsk(c.bot, g);
  if (!ask) return err("Nobody asked anything in this thread yet.");
  const prefix = `${g.channel}:group:${g.chatId}:`;
  let chainId: string, hop: number, askerId: string, askerName: string, askText: string;
  if (ask.handoff) {
    chainId = ask.handoff.chain_id; hop = ask.handoff.hop + 1; askerId = ask.handoff.asker_id; askerName = ask.handoff.asker_name; askText = ask.handoff.ask;
  } else {
    if (!ask.originId.startsWith(prefix)) return err("Nobody asked anything in this thread yet.");
    chainId = newId("chn"); hop = 1; askerId = ask.originId.slice(prefix.length); askerName = ask.originName.replace(/\s\([^()]*\)$/, "").trim() || askerId; askText = ask.text;
  }
  if (hop > RELAY_LIMITS.maxHops) return err(`This request was already handed over ${RELAY_LIMITS.maxHops} times in a row: answer in the thread yourself.`, true);
  if (to.id === c.bot.id || chainBots(chainId).has(to.id)) return err(`${to.name} already had this request: answer it yourself, or say in the thread that you cannot. It can go to ${to.name} again once a person writes in the thread.`);
  const recent = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM channel_handoffs WHERE user_id = ? AND channel = ? AND chat_id = ? AND created_at > ?", c.bot.userId, g.channel, g.chatId, Date.now() - WINDOW_MS)!.n;
  if (recent >= RELAY_LIMITS.perChatPer10Min) return err("Too many hand-offs in this channel in the last few minutes: answer yourself.", true);
  if (!mayTalkTo(to, gTo, askerId)) return err(`${askerName} is not among the people ${to.name} answers in this channel: answer yourself.`);
  const note = clip(scrubHandoff(c.user.id, String(message ?? "")).replace(/\s+/g, " ").trim(), 600); // L46: no secret in a hand-off
  if (!note) return err("Say what you hand over and what you need back.");
  const sinkFrom = groupSinkFor(c.bot, g), sinkTo = groupSinkFor(to, gTo);
  if (!sinkFrom || !sinkTo) return err(`${CHANNEL_LABEL[g.channel]} is not connected for one of you: answer yourself.`);
  const loc = users.localeOf(c.bot.userId);
  // Checked for the audience with the plain name; the service's own mention of the other bot goes in when it is posted.
  const text = tr(loc, "{from} hands over to {to}: {note}", { from: c.bot.name, to: to.name, note });
  const swaps = sinkTo.handle ? [{ plain: to.name, raw: sinkTo.handle }] : [];
  const posted = await guardGroupPost(c.bot, g, text, (t) => t === text && sinkFrom.mention && swaps.length ? sinkFrom.mention(t, swaps, { users: [], roles: [] }) : sinkFrom.text(t));
  const id = newId("hof");
  const at = now();
  const status: RelayStatus = posted === "held" ? "held" : "taken";
  q.run(`INSERT INTO channel_handoffs (id, chain_id, hop, user_id, channel, chat_id, from_bot, to_bot, asker_id, asker_name, ask, note, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, chainId, hop, c.bot.userId, g.channel, g.chatId, c.bot.id, to.id, askerId, clip(askerName, 80), clip(askText, 2000), note, status, at);
  if (ask.handoff) q.run("UPDATE channel_handoffs SET status = 'passed', result = ?, answered_at = ? WHERE id = ? AND status = 'taken'", `→ ${to.name}`, at, ask.handoff.id);
  audit(c.bot.userId, "channel", `${c.bot.name} handed over to ${to.name} in ${CHANNEL_LABEL[g.channel]} group "${g.name}" (hop ${hop})${posted === "held" ? ", held for the owner" : ""}`, c.bot.id);
  if (posted === "held") return { content: `Your hand-off message is held for your owner's check before it is posted, so ${to.name} was not asked. Say nothing more about it in the thread.`, summary: `${g.name} → ${to.name} (held)`, endTurn: true };
  // The other bot answers where the first one was: the same Slack thread, the same Discord message.
  if (sinkFrom.place) sinkTo.follow?.(sinkFrom.place);
  const freshTo = bots.byId(to.id) ?? to;
  const thread = groups.threadFor(freshTo, gTo);
  const label = CHANNEL_LABEL[gTo.channel];
  const who = `${askerName} (${gTo.name}, ${label})`;
  const rowText = tr(loc, "↪ {from} handed this over to you. {asker} asked: “{ask}”. {from}'s note: {note}", { from: c.bot.name, asker: askerName, ask: clip(askText, 2000), note });
  const memberId = `${gTo.channel}:group:${gTo.chatId}:${askerId}`;
  const row = rows.append(freshTo, { kind: "message", role: "user", text: rowText, origin: { kind: "member", id: memberId, name: who } }, thread);
  q.run("UPDATE channel_handoffs SET row_gen = ?, row_seq = ? WHERE id = ?", row.generation, row.seq, id);
  submitMemberMessage(freshTo, rowText, {
    id: memberId, name: who, workspace: `${label} · ${gTo.name}`,
    role: `someone in the group chat "${gTo.name}" on ${label}, whose request ${c.bot.name} (another bot of your owner) handed over to you there; everyone in that group reads your reply. Answer them in the thread. If it is not yours either, say so there rather than handing it on`,
  }, false, thread);
  return { content: `Handed over to ${to.name}. They answer in the thread.`, summary: `${g.name} → ${to.name}`, endTurn: true };
}

const mentionHits = new Map<string, number[]>();
/** channel_mention: posts in the thread with a mention of a group of people the owner named for this channel. */
export async function mentionGroup(c: HandoffCall, groupName: unknown, message: unknown): Promise<{ content: string; isError?: boolean; summary?: string }> {
  const g = groupOfTurn(c.bot, c.thread);
  if (!g) return err("This only works while you answer in a Slack channel or a Discord server channel your owner turned on.");
  const named = mentionsOf(g.id);
  if (!named.length) return err("Your owner has not named any group of people for this channel yet (Settings → Channels → Groups): ask your question in the thread without a mention.");
  const m = named.find((x) => x.name.toLowerCase() === String(groupName ?? "").replace(/^@/, "").trim().toLowerCase());
  if (!m) return err(`No group called "${groupName}" here. The ones you may call: ${named.map((x) => x.name).join(", ")}.`);
  const note = clip(scrubHandoff(c.user.id, String(message ?? "")).trim(), 1500);
  if (!note) return err("Say what you need from them.");
  const key = g.id;
  const t = Date.now();
  const hits = (mentionHits.get(key) ?? []).filter((x) => t - x < WINDOW_MS);
  if (hits.length >= RELAY_LIMITS.mentionsPer10Min) return err("You called groups of people several times in the last few minutes here: wait for their answer.");
  hits.push(t); mentionHits.set(key, hits);
  const sink = groupSinkFor(c.bot, g);
  if (!sink) return err(`${CHANNEL_LABEL[g.channel]} is not connected: ask in the app instead.`);
  const users_: string[] = m.kind === "people" ? m.ids : [];
  const roles: string[] = m.kind === "group" && g.channel === "discord" ? m.ids : [];
  const tokens = m.ids.map((id) => g.channel === "slack" ? (m.kind === "group" ? `<!subteam^${id}>` : `<@${id}>`) : (m.kind === "group" ? `<@&${id}>` : `<@${id}>`)).join(" ");
  // The audience check reads « @Name words »; the service's mention replaces « @Name » only when it is posted (never on
  // the "checking" notice; a held message the owner posts later keeps the plain name).
  const text = `@${m.name} ${note}`;
  const posted = await guardGroupPost(c.bot, g, text, (x) => x === text && sink.mention ? sink.mention(x, [{ plain: `@${m.name}`, raw: tokens }], { users: users_, roles }) : sink.text(x));
  audit(c.bot.userId, "channel", `${c.bot.name} called "${m.name}" in ${CHANNEL_LABEL[g.channel]} group "${g.name}"${posted === "held" ? " (held for the owner)" : ""}`, c.bot.id);
  return posted === "held" ? { content: "Your message is held for your owner's check before it is posted.", summary: `${m.name} (held)` } : { content: `Posted in the thread with a mention of ${m.name}. Do not repeat it.`, summary: `@${m.name}` };
}

/** A bot's finished reply went to a group (channelrelay.ts): the hand-off it was answering is answered. */
export function noteRelayReply(botId: string, g: GroupRecord, text: string) {
  const open = q.get<{ id: string }>("SELECT id FROM channel_handoffs WHERE to_bot = ? AND channel = ? AND chat_id = ? AND status = 'taken' ORDER BY created_at DESC LIMIT 1", botId, g.channel, g.chatId);
  if (open) q.run("UPDATE channel_handoffs SET status = 'answered', result = ?, answered_at = ? WHERE id = ?", clip(text.replace(/\s+/g, " ").trim(), 300), now(), open.id);
}

// ── The owner's view ─────────────────────────────────────────────────────────────────────────────────────────────
function relaysOf(bot: BotRecord, g: GroupRecord): RelayChain[] {
  const chains = q.all<{ chain_id: string }>(`SELECT chain_id, MAX(created_at) AS last FROM channel_handoffs WHERE user_id = ? AND channel = ? AND chat_id = ?
    AND (from_bot = ? OR to_bot = ?) GROUP BY chain_id ORDER BY last DESC LIMIT 10`, bot.userId, g.channel, g.chatId, bot.id, bot.id);
  const nameOf = (id: string) => bots.byId(id)?.name ?? "?";
  return chains.map(({ chain_id }) => ({
    id: chain_id,
    hops: q.all<HandoffRow>("SELECT * FROM channel_handoffs WHERE chain_id = ? AND user_id = ? ORDER BY hop", chain_id, bot.userId).map((r): RelayHop => ({
      id: r.id, hop: r.hop, from: nameOf(r.from_bot), to: nameOf(r.to_bot), asker: r.asker_name, ask: clip(r.ask, 300), note: r.note,
      status: (["taken", "held", "passed", "answered"].includes(r.status) ? r.status : "taken") as RelayStatus, result: r.result, at: r.created_at, answeredAt: r.answered_at,
    })),
  }));
}

const ID_FORMAT: Record<"slack" | "discord", Record<MentionKind, RegExp>> = {
  slack: { group: /^S[A-Z0-9]{6,20}$/, people: /^[UW][A-Z0-9]{6,20}$/ },
  discord: { group: /^\d{15,25}$/, people: /^\d{15,25}$/ },
};

export function registerRelayRoutes(api: Hono<any>, ownAgent: (c: Context) => BotRecord) {
// What the bot is told about the channel on each message there (channelgroups.ts, appended to the speaker's role).
setGroupHint((bot, g) => {
  if (!RELAY_CHANNELS.has(g.channel)) return "";
  const peers = peersOf(bot, g).map((p) => p.bot.name);
  const named = mentionsOf(g.id).map((m) => m.name);
  return [
    peers.length ? `; your owner's other bots in this channel: ${peers.join(", ")} — if one of them is clearly better placed, hand the request over with channel_handoff instead of answering` : "",
    named.length ? `; groups of people you may call in this thread with channel_mention (to ask for a decision): ${named.join(", ")}` : "",
  ].join("");
});
  const groupOf = (c: Context) => {
    const bot = ownAgent(c);
    const g = groups.byId(bot.id, c.req.param("gid") ?? "");
    if (!g) return fail(404, "That group is not on the list.");
    return { bot, g };
  };
  const view = (bot: BotRecord, g: GroupRecord): GroupRelayView => ({ relays: relaysOf(bot, g), mentions: mentionsOf(g.id) });
  api.get("/bots/:id/channel-groups/:gid/relays", (c) => { const { bot, g } = groupOf(c); return c.json(view(bot, g)); });
  api.post("/bots/:id/channel-groups/:gid/mentions", async (c) => {
    const { bot, g } = groupOf(c);
    if (g.channel !== "slack" && g.channel !== "discord") return fail(400, "Groups of people can be named for Slack and Discord only.");
    const b = await body(c);
    const name = String(b.name ?? "").replace(/^@/, "").replace(/\s+/g, " ").trim();
    if (!name || name.length > 40) return fail(400, "Give the group a short name (40 characters at most).");
    const kind: MentionKind = b.kind === "people" ? "people" : "group";
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : String(b.ids ?? "").split(/[\s,;]+/)).map((x: unknown) => String(x).trim()).filter(Boolean))];
    if (!ids.length || ids.length > RELAY_LIMITS.maxIds || !ids.every((x) => ID_FORMAT[g.channel as "slack" | "discord"][kind].test(x))) return fail(400, "Those ids do not look right for this service.");
    if (kind === "group" && g.channel === "slack" && ids.length > 1) return fail(400, "Give one user group id at a time.");
    if (mentionsOf(g.id).length >= RELAY_LIMITS.maxMentionGroups) return fail(409, "This channel already has 20 named groups: remove one first.");
    if (q.get("SELECT 1 FROM channel_mentions WHERE group_id = ? AND name = ? COLLATE NOCASE", g.id, name)) return fail(409, "A group already has this name here.");
    q.run("INSERT INTO channel_mentions (id, bot_id, group_id, name, kind, ids, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", newId("men"), bot.id, g.id, name, kind, JSON.stringify(ids), now());
    audit(bot.userId, "channel", `${bot.name}: ${CHANNEL_LABEL[g.channel]} group "${g.name}" — people to call named "${name}"`, bot.id);
    return c.json(view(bot, g));
  });
  api.delete("/bots/:id/channel-groups/:gid/mentions/:mid", (c) => {
    const { bot, g } = groupOf(c);
    if (!Number(q.run("DELETE FROM channel_mentions WHERE id = ? AND group_id = ? AND bot_id = ?", c.req.param("mid") ?? "", g.id, bot.id).changes)) return fail(404, "This named group no longer exists.");
    audit(bot.userId, "channel", `${bot.name}: ${CHANNEL_LABEL[g.channel]} group "${g.name}" — a named group of people removed`, bot.id);
    return c.json(view(bot, g));
  });
}
