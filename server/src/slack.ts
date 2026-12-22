/**
 * L162 + OpenClaw I3 — Slack as a channel to talk to a bot, through a Slack app of the owner's own, in Socket Mode
 * (no public address needed). Modelled on telegram.ts / telegramplus.ts: the owner links their Slack user with a code
 * from the Sklubot screen; approval questions come with ✅ / ❌ buttons (owner only, never a payment, a vault value or the
 * owner's computer); files the owner sends reach the bot's library and files the bot attaches go back; long replies are
 * split; 👀 on a message that arrives while the bot works (Slack offers bots no "typing…" outside its AI-assistant
 * surface). Anyone else in the workspace who writes to the bot gets an access code (channelaccess.ts) and, once the
 * owner approved them, talks to it as a member, never with the owner's rights (channelrelay.ts). DS-Bot item 4
 * (channelgroups.ts): in a channel, the bot answers only once the owner turned that channel on in Sklubot, when
 * @mentioned (app_mention) or replied to in the thread of one of its messages (or every message, if set), in the thread
 * of the message that called it; approvals never go there, only to the owner's DM.
 *
 * Official Slack APIs only (https://docs.slack.dev):
 *  - Socket Mode: apps.connections.open with the app-level token xapp-… (connections:write) returns a WebSocket URL;
 *    every envelope is acknowledged with its envelope_id; "hello", "disconnect", "events_api", "interactive"
 *    (https://docs.slack.dev/apis/events-api/using-socket-mode/, https://docs.slack.dev/reference/methods/apps.connections.open/).
 *  - Events API "message" events of channel_type "im" (scope im:history) and "app_mention"
 *    (https://docs.slack.dev/reference/events/message.im/, https://docs.slack.dev/reference/events/app_mention/);
 *    for a channel set to "every message" or for replies in a thread, "message" events of channel_type "channel" / "group"
 *    (message.channels with channels:history, message.groups with groups:history:
 *    https://docs.slack.dev/reference/events/message.channels/, https://docs.slack.dev/reference/events/message.groups/);
 *    conversations.info (channels:read) for a channel's name; chat.postMessage thread_ts to answer in a thread.
 *  - Web API with the bot token xoxb-…, JSON bodies (https://docs.slack.dev/apis/web-api/#posting-json): auth.test,
 *    chat.postMessage (chat:write; text recommended under 4,000 characters), chat.update, chat.postEphemeral, users.info
 *    (users:read), conversations.open (im:write), reactions.add (reactions:write), files.getUploadURLExternal +
 *    files.completeUploadExternal (files:write), url_private_download with the bot token (files:read).
 *  - Block Kit "actions" block with "button" elements; a press arrives as an interactive "block_actions" payload
 *    (https://docs.slack.dev/reference/block-kit/blocks/actions-block/, https://docs.slack.dev/reference/interaction-payloads/block_actions-payload/).
 * Every address can point at a local fake for tests (SLACK_API_URL, native/vendors.ts vendorUrl).
 */
import { getLive } from "./bus.js";
import { onTurnEvent } from "./agent/loop.js";
import { assertPublicUrl, guardedFetch } from "./net.js"; import { firstBytes } from "./textdecode.js";
import { vendorUrl } from "./native/vendors.js";
import { newLinkCode, onApproved, type ContactRecord } from "./channelaccess.js";
import { answerApproval, groupSaid, ownerMessage, ownerWindowOf, registerContactSink, splitMessage, strangerMessage, type Sink } from "./channelrelay.js";
import { registerGroupSink } from "./channelgroups.js";
import { channelStore } from "./channelstore.js";
import { chText } from "./channeltext.js";
import type { SlackChannelStatus } from "./channeltypes.js";
import { storeBytes } from "./computer.js";
import { commandAnswer, onlyInApp, privateApproval } from "./telegram.js";
import { audit, bots, users, type BotRecord } from "./store.js";
import type { Attachment } from "./shared.js";
import { markdownImages, toSlackMrkdwn } from "./chatformat.js"; import { SLACK_SIGNS, stopAllWork, trackWork, type WorkState } from "./channelstatus.js";
import { failedSend, registerResender } from "./channelresend.js"; import { phonesWanted } from "./routinedelivery.js";

interface Secret { botToken: string; appToken: string }
interface Info { team: string; teamId: string; botUserId: string; botUser: string; ownerId: string | null; ownerDm: string | null; linkCode: string | null; error: string | null }

const MAX_TEXT = 3900;
const MAX_DOWNLOAD = 20 * 1024 * 1024;
const MAX_UPLOAD = 50 * 1024 * 1024;

export class SlackError extends Error {}

const url = (method: string) => vendorUrl("slack", `https://slack.com/api/${method}`);
/** Same origin as Slack's file host (or the test fake): a file address handed back by Slack that our token may follow. */
const isSlackFileUrl = (raw: string) => { try { return new URL(raw).origin === new URL(vendorUrl("slack", "https://files.slack.com/")).origin; } catch { return false; } };

async function call<T = any>(token: string, method: string, body: Record<string, unknown> = {}, form = false): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await guardedFetch(url(method), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": form ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8" },
      body: form ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)])).toString() : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    // Rate limits: HTTP 429 with Retry-After in seconds (https://docs.slack.dev/apis/web-api/rate-limits/). Waited once.
    if (res.status === 429 && attempt === 0) { await new Promise((r) => setTimeout(r, Math.min(30, Number(res.headers.get("retry-after") ?? 1)) * 1000)); continue; }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!data.ok) throw new SlackError(data.error ?? `Slack answered ${res.status}`);
    return data as T;
  }
}

const load = (botId: string) => channelStore.get<Secret, Info>(botId, "slack");
const patch = (botId: string, change: (i: Info) => Info) => channelStore.patch<Info>(botId, "slack", change);

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Sends a reply: Markdown turned into mrkdwn (chatformat.ts), images written in Markdown as image blocks
 * (https://docs.slack.dev/reference/block-kit/blocks/image-block/: image_url + alt_text), split under 4,000 characters.
 * With `botId`, the parts that could not go out are kept with « Renvoyer » (channelresend.ts, DS-Bot row 127).
 */
async function post(token: string, channel: string, text: string, blocks?: unknown[], threadTs?: string, botId?: string, swaps: { plain: string; raw: string }[] = []): Promise<string | null> {
  let last: string | null = null;
  const { text: words, images } = markdownImages(text);
  const pics = images.map((i) => ({ type: "image", image_url: i.url, alt_text: (i.alt || "image").slice(0, 2000) }));
  const parts = splitMessage(words, MAX_TEXT);
  if (!parts.length && pics.length) parts.push("");
  for (const [i, raw] of parts.entries()) {
    let part = toSlackMrkdwn(raw);
    // V1-013: Sklubot's own mentions (« <@U…> », « <!subteam^S…> ») go in after the escaping, once each.
    for (let k = 0; k < swaps.length; k++) { const at = part.indexOf(toSlackMrkdwn(swaps[k].plain)); if (at >= 0) { part = part.slice(0, at) + swaps[k].raw + part.slice(at + toSlackMrkdwn(swaps[k].plain).length); swaps = swaps.filter((_x, j) => j !== k); k--; } }
    const lastOne = i === parts.length - 1;
    const extra = (blocks || pics.length) && lastOne ? { blocks: [...(part.trim() ? [{ type: "section", text: { type: "mrkdwn", text: part.slice(0, 3000) } }] : []), ...pics, ...(blocks ?? [])] } : {};
    const r = await call<{ ts?: string }>(token, "chat.postMessage", { channel, text: part || images.map((x) => x.alt).join(" ") || " ", ...extra, ...(threadTs ? { thread_ts: threadTs } : {}) }).catch((err) => { console.error("[slack send]", (err as Error).message); return null; });
    if (!r) { const bot = botId ? bots.byId(botId) : null; if (bot) failedSend(bot, "slack", { chat: channel, ...(threadTs ? { thread: threadTs } : {}) }, parts.slice(i).join("\n\n")); return last; }
    last = r?.ts ?? last;
  }
  return last;
}

/** Uploads one file to a conversation: getUploadURLExternal, the bytes to the upload URL, completeUploadExternal. */
async function upload(token: string, channel: string, a: Pick<Attachment, "name" | "mime">, bytes: Buffer): Promise<boolean> {
  if (bytes.length > MAX_UPLOAD || !bytes.length) return false;
  const u = await call<{ upload_url: string; file_id: string }>(token, "files.getUploadURLExternal", { filename: a.name, length: bytes.length }, true);
  if (!isSlackFileUrl(u.upload_url)) throw new SlackError("unexpected upload address");
  const res = await guardedFetch(u.upload_url, { method: "POST", headers: { "content-type": a.mime || "application/octet-stream" }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(120_000), redirect: "error" });
  if (!res.ok) return false;
  await call(token, "files.completeUploadExternal", { files: [{ id: u.file_id, title: a.name }], channel_id: channel });
  return true;
}

function sinkTo(botId: string, channel: string): Sink | null {
  const s = load(botId);
  if (!s) return null;
  const token = s.secret.botToken;
  return { text: async (t) => { await post(token, channel, t, undefined, undefined, botId); }, file: (a, bytes) => upload(token, channel, a, bytes) };
}

/** The owner's direct-message conversation with the bot (opened once, kept). */
async function ownerDm(botId: string): Promise<string | null> {
  const s = load(botId);
  if (!s?.info.ownerId) return null;
  if (s.info.ownerDm) return s.info.ownerDm;
  const r = await call<{ channel?: { id?: string } }>(s.secret.botToken, "conversations.open", { users: s.info.ownerId }).catch(() => null);
  const id = r?.channel?.id ?? null;
  if (id) patch(botId, (i) => ({ ...i, ownerDm: id }));
  return id;
}

// ── Receiving ────────────────────────────────────────────────────────────────────────────────────────────────────
const names = new Map<string, { name: string; at: number }>();
async function nameOf(token: string, user: string): Promise<string> {
  const hit = names.get(user);
  if (hit && Date.now() - hit.at < 3600_000) return hit.name;
  const r = await call<{ user?: { real_name?: string; name?: string; profile?: { display_name?: string } } }>(token, "users.info", { user }, true).catch(() => null);
  const name = r?.user?.profile?.display_name || r?.user?.real_name || r?.user?.name || user;
  names.set(user, { name, at: Date.now() });
  if (names.size > 2000) names.delete(names.keys().next().value!);
  return name;
}

interface SlackFile { name?: string; mimetype?: string; size?: number; url_private_download?: string }
interface MessageEvent { type: string; channel_type?: string; channel: string; user?: string; text?: string; ts: string; thread_ts?: string; bot_id?: string; subtype?: string; files?: SlackFile[] }

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};

async function download(token: string, f: SlackFile): Promise<Buffer> {
  if ((f.size ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  if (!f.url_private_download || !isSlackFileUrl(f.url_private_download)) throw new SlackError("no file address");
  const res = await guardedFetch(f.url_private_download, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000), redirect: "error" });
  if (!res.ok) throw new SlackError(`file ${res.status}`);
  const bytes = await firstBytes(res, MAX_DOWNLOAD + 1);
  if (bytes.length > MAX_DOWNLOAD) throw new RangeError("too large");
  return bytes;
}

export async function handleDm(botId: string, ev: MessageEvent) {
  const bot = bots.byId(botId);
  const s = load(botId);
  if (!bot || !s || !ev.user || ev.bot_id || ev.user === s.info.botUserId) return;
  if (ev.subtype && ev.subtype !== "file_share") return;
  const token = s.secret.botToken;
  const loc = users.localeOf(bot.userId);
  const reply = (t: string) => post(token, ev.channel, t);
  const text = (ev.text ?? "").trim();
  if (!s.info.ownerId) {
    // Not linked yet: only the person who has the code from the Sklubot screen can claim this bot.
    const code = text.replace(/^\/?start\s+/i, "").trim().toUpperCase();
    if (s.info.linkCode && code === s.info.linkCode) {
      patch(botId, (i) => ({ ...i, ownerId: ev.user!, ownerDm: ev.channel, linkCode: null }));
      audit(bot.userId, "channel", `${bot.name}: Slack linked (${s.info.team})`, bot.id);
      await reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    } else await reply(chText(loc, "🔒 To link this bot, send the code shown in Sklubot."));
    return;
  }
  if (ev.user !== s.info.ownerId) {
    const name = await nameOf(token, ev.user);
    await strangerMessage(bot, "slack", { id: ev.user, name, replyTo: ev.channel }, text, !!ev.files?.length, reply);
    return;
  }
  const cmd = /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); await reply(commandAnswer(bot, COMMANDS[cmd])); audit(bot.userId, "channel", `${bot.name}: Slack !${cmd}`, bot.id); return; }
  const attachments: Attachment[] = [];
  for (const f of ev.files ?? []) {
    try {
      const bytes = await download(token, f);
      const name = String(f.name ?? "file").replace(/[/\\\0]/g, "_").slice(0, 200);
      attachments.push({ ...storeBytes(bot.id, "uploads", name, bytes), mime: f.mimetype || "application/octet-stream" });
      audit(bot.userId, "channel", `${bot.name}: Slack file received (${name})`, bot.id);
    } catch (err) {
      await reply(chText(loc, err instanceof RangeError ? "This file is over 20 MB: send it from the app instead." : "I could not get this file. Try again, or send it from the app."));
    }
  }
  const sink = sinkTo(botId, ev.channel);
  if (!sink) return;
  if (s.info.ownerDm !== ev.channel) patch(botId, (i) => ({ ...i, ownerDm: ev.channel }));
  const out = ownerMessage(bot, "slack", text, attachments, sink);
  // Nightly l. 179: eyes now, then ✅ / ❌ / ⏹ on the owner's message (channelstatus.ts).
  if (out.seq !== undefined) trackWork(bot, out.seq, loc, signOn(token, ev.channel, ev.ts));
  if (out.paused) await reply(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
}

interface BlockAction { type: string; user?: { id: string }; channel?: { id: string }; container?: { channel_id?: string; message_ts?: string }; message?: { ts?: string; text?: string }; actions?: { action_id?: string; value?: string }[] }

export async function handleAction(botId: string, p: BlockAction) {
  const bot = bots.byId(botId);
  const s = load(botId);
  if (!bot || !s || p.type !== "block_actions") return;
  const act = p.actions?.[0];
  if (!act || (act.action_id !== "sk_ap_y" && act.action_id !== "sk_ap_n") || !/^[\w-]{1,80}$/.test(act.value ?? "")) return;
  const token = s.secret.botToken;
  const channel = p.channel?.id ?? p.container?.channel_id ?? "";
  const ts = p.message?.ts ?? p.container?.message_ts ?? "";
  if (!p.user || p.user.id !== s.info.ownerId) {
    if (p.user && channel) await call(token, "chat.postEphemeral", { channel, user: p.user.id, text: chText(users.localeOf(bot.userId), "🔒 Only the owner of this bot can answer.") }).catch(() => {});
    return;
  }
  const said = answerApproval(bot, act.value!, act.action_id === "sk_ap_y", "Slack", privateApproval);
  // The buttons go away and the answer shows in their place.
  if (channel && ts) await call(token, "chat.update", { channel, ts, text: `${p.message?.text ?? ""}\n${said}`.trim(), blocks: [] }).catch(() => {});
}

/** Sets one status sign on a message, removing the previous one this bot put there (reactions:write). */
function signOn(token: string, channel: string, ts: string): (st: WorkState) => void {
  let prev: string | null = null;
  return (st) => {
    const name = SLACK_SIGNS[st];
    const old = prev;
    prev = name;
    void (async () => {
      if (old && old !== name) await call(token, "reactions.remove", { channel, timestamp: ts, name: old }).catch(() => {});
      await call(token, "reactions.add", { channel, timestamp: ts, name }).catch(() => {});
    })();
  };
}

// ── The connection ───────────────────────────────────────────────────────────────────────────────────────────────
interface Socket { ws: WebSocket | null; stopped: boolean; timer?: NodeJS.Timeout; tries: number }
const sockets = new Map<string, Socket>();

function connect(botId: string, sock: Socket) {
  if (sock.stopped) return;
  const retry = () => {
    if (sock.stopped) return;
    sock.tries = Math.min(sock.tries + 1, 6);
    sock.timer = setTimeout(() => connect(botId, sock), Math.min(60_000, Number(process.env.CHANNEL_RETRY_MS ?? 1000) * 2 ** sock.tries));
    sock.timer.unref?.();
  };
  void (async () => {
    const s = load(botId);
    if (!s || !bots.byId(botId)) { sock.stopped = true; sockets.delete(botId); return; }
    const j = await call<{ url?: string }>(s.secret.appToken, "apps.connections.open", {}, true);
    if (!j.url || !/^wss?:\/\//.test(j.url)) throw new SlackError("Slack did not open a Socket Mode connection");
    // The WebSocket address is checked like any outgoing request: public addresses only.
    await assertPublicUrl(j.url.replace(/^ws/, "http"));
    if (sock.stopped) return;
    const ws = new WebSocket(j.url);
    sock.ws = ws;
    ws.addEventListener("message", (m) => {
      let msg: any;
      try { msg = JSON.parse(String(m.data)); } catch { return; }
      // Every envelope is acknowledged at once, so Slack does not send it again.
      if (msg.envelope_id) ws.send(JSON.stringify({ envelope_id: msg.envelope_id }));
      if (msg.type === "hello") { sock.tries = 0; patch(botId, (i) => ({ ...i, error: null })); }
      else if (msg.type === "disconnect") ws.close();
      else if (msg.type === "events_api") void onEvent(botId, msg.payload?.event).catch((err) => console.error("[slack event]", (err as Error).message));
      else if (msg.type === "interactive") void handleAction(botId, msg.payload ?? {}).catch((err) => console.error("[slack action]", (err as Error).message));
    });
    ws.addEventListener("close", () => { if (sock.ws === ws) sock.ws = null; retry(); });
    ws.addEventListener("error", () => { /* "close" follows */ });
  })().catch((err) => {
    const msg = (err as Error).message;
    patch(botId, (i) => ({ ...i, error: msg }));
    // A revoked or wrong token will not get better by itself: stop until the owner connects again.
    if (/invalid_auth|not_authed|token_revoked|account_inactive/.test(msg)) { sock.stopped = true; sockets.delete(botId); return; }
    retry();
  });
}

// ── Channels (DS-Bot item 4) ─────────────────────────────────────────────────────────────────────────────────────
/** Threads the bot posted in or answered (a reply there calls it), and the thread a channel's next reply goes in. */
const ownThreads = new Set<string>();
const lastThread = new Map<string, string>();
const channelNames = new Map<string, string>();
async function channelName(token: string, id: string): Promise<string> {
  const hit = channelNames.get(id);
  if (hit !== undefined) return hit;
  const r = await call<{ channel?: { name?: string } }>(token, "conversations.info", { channel: id }, true).catch(() => null);
  const name = r?.channel?.name ? `#${r.channel.name}` : "";
  channelNames.set(id, name);
  if (channelNames.size > 2000) channelNames.delete(channelNames.keys().next().value!);
  return name;
}
const remember = (set: Set<string>, key: string) => { set.add(key); if (set.size > 5000) set.delete(set.values().next().value!); };

async function handleChannel(botId: string, ev: MessageEvent, mention: boolean) {
  const bot = bots.byId(botId);
  const s = load(botId);
  if (!bot || !s || !ev.user || ev.bot_id || ev.user === s.info.botUserId) return;
  if (ev.subtype && ev.subtype !== "file_share") return;
  const self = s.info.botUserId;
  // A message that mentions the bot also comes as app_mention: handled once, from there.
  if (!mention && self && (ev.text ?? "").includes(`<@${self}>`)) return;
  const token = s.secret.botToken;
  const thread = ev.thread_ts ?? ev.ts;
  const addressed = mention || (!!ev.thread_ts && ownThreads.has(`${ev.channel}:${ev.thread_ts}`));
  const said = await groupSaid(bot, "slack", {
    chatId: ev.channel, chatName: await channelName(token, ev.channel), sender: { id: ev.user, name: await nameOf(token, ev.user) },
    isOwner: !!s.info.ownerId && ev.user === s.info.ownerId, text: (ev.text ?? "").replaceAll(`<@${self}>`, "").trim(), addressed, hasFile: !!ev.files?.length,
  }, (t) => post(token, ev.channel, t, undefined, thread));
  if (said === "taken") {
    lastThread.set(`${botId}:${ev.channel}`, thread);
    remember(ownThreads, `${ev.channel}:${thread}`);
    if (getLive(bot.id).running) void call(token, "reactions.add", { channel: ev.channel, timestamp: ev.ts, name: "eyes" }).catch(() => {});
  }
}

async function onEvent(botId: string, ev: MessageEvent | undefined) {
  if (!ev) return;
  if (ev.type === "message" && ev.channel_type === "im") return handleDm(botId, ev);
  if (ev.type === "message" && (ev.channel_type === "channel" || ev.channel_type === "group")) return handleChannel(botId, ev, false);
  if (ev.type === "app_mention" && !ev.bot_id) return handleChannel(botId, ev, true);
}

function startSocket(botId: string) {
  stopSocket(botId);
  const sock: Socket = { ws: null, stopped: false, tries: 0 };
  sockets.set(botId, sock);
  connect(botId, sock);
}
function stopSocket(botId: string) {
  const s = sockets.get(botId);
  if (!s) return;
  s.stopped = true;
  clearTimeout(s.timer);
  s.ws?.close();
  sockets.delete(botId);
}

const TOKENS = { bot: /^xoxb-[A-Za-z0-9-]{10,200}$/, app: /^xapp-[A-Za-z0-9-]{10,200}$/ };

export const slack = {
  status(bot: BotRecord): SlackChannelStatus {
    const i = channelStore.info<Info>(bot.id, "slack");
    return { connected: !!i, team: i?.team ?? null, botUser: i?.botUser ?? null, linked: !!i?.ownerId, linkCode: i && !i.ownerId ? i.linkCode : null, online: sockets.get(bot.id)?.ws?.readyState === WebSocket.OPEN, error: i?.error ?? null };
  },
  /** Checks the bot token with auth.test, seals both tokens, opens the Socket Mode connection. Tokens never go to a log. */
  async connect(bot: BotRecord, raw: { botToken?: unknown; appToken?: unknown }): Promise<SlackChannelStatus> {
    const botToken = String(raw.botToken ?? "").trim();
    const appToken = String(raw.appToken ?? "").trim();
    if (!TOKENS.bot.test(botToken)) throw new SlackError("The bot token starts with xoxb- (OAuth & Permissions → Bot User OAuth Token).");
    if (!TOKENS.app.test(appToken)) throw new SlackError("The app-level token starts with xapp- (Basic Information → App-Level Tokens, scope connections:write).");
    const me = await call<{ team?: string; team_id?: string; user_id?: string; user?: string }>(botToken, "auth.test").catch((err) => { throw new SlackError(`Slack refused the bot token (${(err as Error).message}).`); });
    await call(appToken, "apps.connections.open", {}, true).catch((err) => { throw new SlackError(`Slack refused the app-level token (${(err as Error).message}). Is Socket Mode on?`); });
    channelStore.set(bot.id, "slack", { botToken, appToken } satisfies Secret, { team: me.team ?? "", teamId: me.team_id ?? "", botUserId: me.user_id ?? "", botUser: me.user ?? "", ownerId: null, ownerDm: null, linkCode: newLinkCode(), error: null } satisfies Info);
    audit(bot.userId, "channel", `${bot.name}: Slack app connected (${me.team ?? "?"})`, bot.id);
    startSocket(bot.id);
    return slack.status(bot);
  },
  disconnect(bot: BotRecord) {
    stopSocket(bot.id);
    channelStore.remove(bot.id, "slack");
    audit(bot.userId, "channel", `${bot.name}: Slack disconnected`, bot.id);
  },
  start() {
    for (const id of channelStore.botsWith("slack")) if (bots.byId(id)) startSocket(id);
    // What the bot waits for (approvals with buttons, questions) and says on its own reaches the owner's Slack.
    onTurnEvent((e) => {
      const s = load(e.bot.id);
      if (!s?.info.ownerId) return;
      if (e.type === "reply" && ownerWindowOf(e.bot.id) === "slack") return; // already sent through the owner's window
      if (e.type === "reply" && !phonesWanted(e.runId)) return; // a routine's result goes where its owner chose (routinedelivery.ts)
      void (async () => {
        const dm = await ownerDm(e.bot.id);
        if (!dm) return;
        const loc = users.localeOf(e.bot.userId);
        if (e.type === "waiting") {
          const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
          const buttons = answerable ? [{ type: "actions", elements: [
            { type: "button", text: { type: "plain_text", text: `✅ ${chText(loc, "Yes")}` }, style: "primary", action_id: "sk_ap_y", value: e.approvalId },
            { type: "button", text: { type: "plain_text", text: `❌ ${chText(loc, "No")}` }, style: "danger", action_id: "sk_ap_n", value: e.approvalId },
          ] }] : undefined;
          await post(s.secret.botToken, dm, `⏳ ${e.text}${e.approvalId && !answerable ? `\n${chText(loc, "🔒 Answer in the app.")}` : ""}`, buttons, undefined, e.bot.id);
          return;
        }
        await post(s.secret.botToken, dm, e.text, undefined, undefined, e.bot.id);
      })().catch((err) => console.error("[slack notify]", (err as Error).message));
    });
  },
  stopAll() { for (const id of [...sockets.keys()]) stopSocket(id); },
  /** The owner's direct message with the bot, for a routine's result (routinedelivery.ts); false when not linked. */
  async toOwner(bot: BotRecord, text: string): Promise<boolean> {
    const s = load(bot.id);
    const dm = s?.info.ownerId ? await ownerDm(bot.id) : null;
    if (!s || !dm) return false;
    return (await post(s.secret.botToken, dm, text, undefined, undefined, bot.id)) !== null;
  },
};

// A channel's replies go in the thread of the message that called the bot (and a reply there calls it again).
registerGroupSink("slack", (bot, g) => {
  const s = load(bot.id);
  if (!s) return null;
  const key = `${bot.id}:${g.chatId}`;
  return {
    text: async (t) => { const th = lastThread.get(key); const ts = await post(s.secret.botToken, g.chatId, t, undefined, th, bot.id); remember(ownThreads, `${g.chatId}:${th ?? ts}`); },
    // V1-013 (channelhandoff.ts): another bot of the owner answers in this thread after a hand-off; mentioned as « <@U…> ».
    place: lastThread.get(key), follow: (th) => { lastThread.set(key, th); remember(ownThreads, `${g.chatId}:${th}`); },
    handle: s.info.botUserId ? `<@${s.info.botUserId}>` : undefined,
    mention: async (t, swaps) => { const th = lastThread.get(key); const ts = await post(s.secret.botToken, g.chatId, t, undefined, th, bot.id, swaps); remember(ownThreads, `${g.chatId}:${th ?? ts}`); },
  };
});
// An approved person's replies go to their direct message with the bot; they hear when the owner approves them.
registerContactSink("slack", (bot, c: ContactRecord) => (c.replyTo ? sinkTo(bot.id, c.replyTo) : null));
onApproved("slack", (bot, c) => { if (c.replyTo) void sinkTo(bot.id, c.replyTo)?.text(chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name })); });
// DS-Bot row 127: « Renvoyer » sends the kept text again to the same conversation (and thread); throws while Slack refuses.
registerResender("slack", async (bot, target, text) => {
  const s = load(bot.id);
  if (!s) throw new SlackError("Slack is not connected");
  for (const part of splitMessage(markdownImages(text).text, MAX_TEXT)) await call(s.secret.botToken, "chat.postMessage", { channel: target.chat, text: toSlackMrkdwn(part), ...(target.thread ? { thread_ts: target.thread } : {}) });
});
