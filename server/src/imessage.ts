/**
 * iMessage as a channel to talk to a bot — self-hosted like Signal (signal.ts), but the side service is
 * BlueBubbles on the owner's own Mac: Apple only lets official apps talk iMessage, so the Mac the owner
 * dedicates (signed into a dedicated Apple ID, Messages.app working) runs the free BlueBubbles server,
 * which Sklubot drives over its REST API (https://docs.bluebubbles.app/server/developer-guides/rest-api-and-webhooks):
 *  - GET  /api/v1/ping?password=… → { status: 200, message, data: "pong" } (checked at connect)
 *  - POST /api/v1/message/text?password=… { chatGuid, tempGuid, message } → { status, data: { guid, … } }
 *  - POST /api/v1/message/attachment?password=… (multipart: chatGuid, tempGuid, message, attachment file)
 *  - GET  /api/v1/message?password=…&limit=&sort=DESC&after=<epoch ms> → { data: Message[] } (polling;
 *    Message: guid, text, subject, isFromMe, dateCreated (epoch ms), handle { address, service },
 *    chats [{ guid, chatIdentifier, displayName, participants [{ address, service }] }], attachments […])
 *  - GET  /api/v1/attachment/<guid>/download?password=… (an attachment's bytes)
 *  - POST /api/v1/chat/<guid>/typing?password=… (typing indicator; needs BlueBubbles' Private API — best-effort)
 * Replies go to a chatGuid ("any;-;+336…", "any;-;user@icloud.com", "any;+;chat…" for a group).
 *
 * Everything else is the channels discipline (channelaccess.ts, channelrelay.ts, channelgroups.ts), exactly
 * as Signal: the owner links their own iMessage address with the code from the screen, anyone else gets an
 * access code (1 hour) and talks as a member once approved; files from the owner reach the bot's library and
 * files the bot attaches go back; approvals are answered « oui » / « non » (never a payment, a vault value or
 * the owner's computer: telegram.ts privateApproval); a group answers only once the owner turned it on in
 * Sklubot. No structured mentions exist here, so in a group the bot feels called when it is named in the text
 * or when the owner writes — said plainly in the settings.
 *
 * The service's address is usually the Mac at home (a private/LAN address or a Cloudflare tunnel URL).
 * The same narrow exception as Signal: a private address only when the bot's owner is the server's owner or
 * an operator (hosted.ts isOperator), and then only for that exact origin (net.ts privateOrigin); anyone
 * else must give a public https:// address. The server password is the service's only secret: it is sealed
 * in the bot's channel row (channelstore.ts) like the other channels' tokens, and never logged (every URL
 * built here carries it only as a query parameter, and errors name the host, never the URL).
 *
 * Honest limits, said in the settings too: the Mac must stay awake and signed in; a dedicated Apple ID is
 * strongly recommended (an Apple ID used this way can be flagged by Apple); group mentions are name-based.
 */
import { randomUUID } from "node:crypto";
import { getLive } from "./bus.js";
import { onTurnEvent } from "./agent/loop.js";
import { assertPublicUrl, BlockedAddressError, guardedFetch } from "./net.js"; import { ANSWER_BYTES, firstBytes, firstText } from "./textdecode.js";
import { newLinkCode, onApproved, type ContactRecord } from "./channelaccess.js";
import { answerApproval, groupSaid, ownerMessage, ownerWindowOf, registerContactSink, splitMessage, strangerMessage, type Sink } from "./channelrelay.js";
import { registerGroupSink } from "./channelgroups.js";
import { channelStore } from "./channelstore.js";
import { chText } from "./channeltext.js";
import type { ImessageChannelStatus } from "./channeltypes.js";
import { storeBytes } from "./computer.js";
import { isOperator } from "./hosted.js";
import { commandAnswer, onlyInApp, privateApproval } from "./telegram.js";
import { approvals, audit, bots, users, type BotRecord } from "./store.js";
import type { Attachment, Locale } from "./shared.js";
import { stopAllWork } from "./channelstatus.js";
import { failedSend, registerResender } from "./channelresend.js";
import { phonesWanted } from "./routinedelivery.js";

/** The service password is the secret; everything else (address, link state) is plain info. */
type Secret = { password: string };
interface Info {
  service: string; local: boolean;
  ownerAddress: string | null; ownerChatGuid: string | null; linkCode: string | null; error: string | null;
}
type Loaded = { secret: Secret; info: Info };

const MAX_TEXT = 4000;
const MAX_DOWNLOAD = 16 * 1024 * 1024;
const MAX_UPLOAD = 16 * 1024 * 1024;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pollMs = () => Math.max(2, Math.min(60, Number(process.env.IMESSAGE_POLL_S ?? 5))) * 1000;

export class ImessageError extends Error {
  constructor(message: string, readonly vars: Record<string, string | number> = {}, readonly status = 0) { super(message); }
  said(locale: Locale | undefined) { return chText(locale, this.message, this.vars); }
}

const load = (botId: string) => channelStore.get<Secret, Info>(botId, "imessage");
const infoOf = (botId: string): Info | null => channelStore.info<Info>(botId, "imessage");
function patchInfo(botId: string, change: Partial<Info>) {
  channelStore.patch<Info>(botId, "imessage", (cur) => ({ ...(cur as Info), ...change }));
}

/** The one origin allowed on a private network: the owner's Mac service, while its bot's owner may still use one. */
function privateOriginOf(botId: string, info: Info): string | undefined {
  if (!info.local) return undefined;
  const bot = bots.byId(botId);
  return bot && isOperator(bot.userId) ? new URL(info.service).origin : undefined;
}

async function rest<T = any>(botId: string, s: Loaded, method: string, pathName: string, body?: unknown, form?: FormData): Promise<T> {
  const url = `${s.info.service}${pathName}${pathName.includes("?") ? "&" : "?"}password=${encodeURIComponent(s.secret.password)}`;
  const res = await guardedFetch(url, {
    method,
    headers: form ? {} : body !== undefined ? { "content-type": "application/json" } : {},
    privateOrigin: privateOriginOf(botId, s.info),
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(60_000),
  }).catch((err) => {
    if (err instanceof ImessageError) throw err;
    throw new ImessageError("Could not reach the iMessage service ({why}).", { why: new URL(s.info.service).host });
  });
  const text = await firstText(res, ANSWER_BYTES).catch(() => "");
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok || (typeof data?.status === "number" && data.status >= 400)) {
    throw new ImessageError(data?.message ? `${String(data.message).trim().slice(0, 200)} (${res.status})` : `iMessage service answered ${res.status}`, {}, res.status);
  }
  return data as T;
}

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────────────────

const sentGuids = new Set<string>();
const rememberSent = (guid: unknown) => {
  if (typeof guid !== "string" || !guid) return;
  sentGuids.add(guid);
  if (sentGuids.size > 5000) sentGuids.delete(sentGuids.values().next().value!);
};

async function post(botId: string, to: string, text: string, o: { botId?: string } = {}): Promise<string | null> {
  const s = load(botId);
  if (!s) return null;
  let last: string | null = null;
  const parts = splitMessage(text, MAX_TEXT);
  for (const [i, part] of parts.entries()) {
    try {
      const r = await rest(botId, s, "POST", "/api/v1/message/text", { chatGuid: to, tempGuid: `temp-${randomUUID()}`, message: part, text: part });
      const guid = typeof r?.data?.guid === "string" ? r.data.guid : null;
      rememberSent(guid);
      last = guid ?? last;
    } catch (err) {
      console.error("[imessage send]", (err as Error).message);
      const bot = o.botId ? bots.byId(o.botId) : null;
      if (bot) failedSend(bot, "imessage", { chat: to }, parts.slice(i).join("\n\n"));
      return last;
    }
  }
  return last;
}

async function uploadTo(botId: string, to: string, a: Pick<Attachment, "name" | "mime">, bytes: Buffer): Promise<boolean> {
  const s = load(botId);
  if (!s || !bytes.length || bytes.length > MAX_UPLOAD) return false;
  const name = a.name.replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
  const form = new FormData();
  form.set("chatGuid", to);
  form.set("tempGuid", `temp-${randomUUID()}`);
  form.set("message", "");
  form.set("attachment", new Blob([new Uint8Array(bytes)] as BlobPart[], { type: a.mime || "application/octet-stream" }), name);
  await rest(botId, s, "POST", "/api/v1/message/attachment", undefined, form);
  return true;
}

function sinkTo(botId: string, to: string): Sink | null {
  if (!load(botId)) return null;
  return {
    text: async (t) => { await post(botId, to, t, { botId }); },
    file: async (a, bytes) => uploadTo(botId, to, a, bytes).catch(() => false),
  };
}

/** Typing… best-effort (needs BlueBubbles' Private API; errors are silence). */
function keepTyping(botId: string, to: string) {
  const started = Date.now();
  const tick = () => {
    const s = load(botId);
    if (!s) return;
    if (Date.now() - started > 10 * 60_000 || (Date.now() - started > 8000 && !getLive(botId).running)) return;
    void rest(botId, s, "POST", `/api/v1/chat/${encodeURIComponent(to)}/typing`, {}).catch(() => {});
    setTimeout(tick, 8000).unref();
  };
  tick();
}

// ── Receiving ────────────────────────────────────────────────────────────────────────────────────────────────────

interface BbAttachment { guid?: string; transferName?: string; fileName?: string; name?: string; mimeType?: string; mime?: string; fileSize?: number; totalBytes?: number }
interface BbMessage {
  guid?: string; text?: string | null; subject?: string | null; isFromMe?: boolean; dateCreated?: number;
  handle?: { address?: string; service?: string };
  chats?: { guid?: string; chatIdentifier?: string; displayName?: string; participants?: { address?: string }[] }[];
  attachments?: BbAttachment[];
  associatedMessageGuid?: string | null; associatedMessageType?: number | null;
}

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};
const YES = new Set(["oui", "o", "yes", "y", "si", "sí", "ja", "sim", "是", "好"]);
const NO = new Set(["non", "n", "no", "nein", "não", "nao", "否", "不"]);
const answerWord = (text: string): boolean | null => {
  const w = text.trim().toLowerCase().replace(/(?<![.!。！\s])[.!。！\s]+$/u, "");
  return YES.has(w) ? true : NO.has(w) ? false : null;
};

/** Approval questions posted to the owner and still open, with the guid of the message that asked each one. */
const asked = new Map<string, { approvalId: string; guid: string | null }[]>();

function answerAsked(bot: BotRecord, allow: boolean, quotedGuid: string | null): string | null {
  const open = (asked.get(bot.id) ?? []).filter((x) => approvals.byId(x.approvalId)?.status === "pending");
  asked.set(bot.id, open);
  const q = open.find((x) => x.guid && quotedGuid && x.guid === quotedGuid) ?? open.at(-1);
  if (!q) return null;
  asked.set(bot.id, open.filter((x) => x !== q));
  return answerApproval(bot, q.approvalId, allow, "iMessage", privateApproval);
}

async function download(botId: string, s: Loaded, a: BbAttachment): Promise<Buffer> {
  const declared = Number(a.totalBytes ?? a.fileSize ?? 0);
  if (declared > MAX_DOWNLOAD) throw new RangeError("too large");
  if (!a.guid) throw new ImessageError("no attachment guid");
  const url = `${s.info.service}/api/v1/attachment/${encodeURIComponent(a.guid)}/download?password=${encodeURIComponent(s.secret.password)}`;
  const res = await guardedFetch(url, { privateOrigin: privateOriginOf(botId, s.info), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new ImessageError(`file ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  const bytes = await firstBytes(res, MAX_DOWNLOAD + 1);
  if (bytes.length > MAX_DOWNLOAD) throw new RangeError("too large");
  return bytes;
}

export async function handleMessage(botId: string, data: BbMessage) {
  const bot = bots.byId(botId);
  const s = load(botId);
  if (!bot || !s || !data || data.isFromMe) return;
  if (data.associatedMessageGuid || data.associatedMessageType) return; // reactions/tapbacks are not messages to answer
  const chat = data.chats?.[0];
  const chatGuid = typeof chat?.guid === "string" ? chat.guid : null;
  const sender = String(data.handle?.address ?? "").trim();
  if (!chatGuid || !sender) return;
  // A group chatGuid reads "any;+;chat…" where a 1:1 chat reads "any;-;<address>" (BlueBubbles API):
  // participant counts vary by server version, the guid form does not.
  const isGroup = /^any;\+\;/i.test(chatGuid);
  const text = [data.subject?.trim(), String(data.text ?? "").trim()].filter(Boolean).join("\n").trim();
  const files = (data.attachments ?? []).filter((a) => a?.guid);
  if (!text && !files.length) return;
  const loc = users.localeOf(bot.userId);
  const isOwner = !!s.info.ownerAddress && s.info.ownerAddress === sender;

  if (isGroup) {
    const named = new RegExp(`(^|[^\\p{L}])@?${bot.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "iu").test(text);
    const said = await groupSaid(bot, "imessage", {
      chatId: chatGuid, chatName: String(chat?.displayName || chat?.chatIdentifier || ""),
      sender: { id: sender, name: sender }, isOwner, text, addressed: isOwner || named, hasFile: files.length > 0,
    }, (t) => post(botId, chatGuid, t, { botId }));
    if (said === "taken") keepTyping(botId, chatGuid);
    return;
  }

  const reply = (t: string) => post(botId, chatGuid, t, { botId });
  if (!s.info.ownerAddress) {
    const code = text.replace(/^[!/]?start\s+/i, "").trim().toUpperCase();
    if (s.info.linkCode && code === s.info.linkCode) {
      patchInfo(botId, { ownerAddress: sender, ownerChatGuid: chatGuid, linkCode: null });
      audit(bot.userId, "channel", `${bot.name}: iMessage linked`, bot.id);
      await reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    } else await reply(chText(loc, "🔒 To link this bot, send the code shown in Sklubot."));
    return;
  }
  if (!isOwner) {
    await strangerMessage(bot, "imessage", { id: sender, name: sender, replyTo: chatGuid }, text, files.length > 0, reply);
    return;
  }
  const say = (t: string) => post(botId, chatGuid, t, { botId });
  const yes = files.length ? null : answerWord(text);
  if (yes !== null) {
    const said = answerAsked(bot, yes, typeof data.associatedMessageGuid === "string" ? data.associatedMessageGuid : null);
    if (said) { await say(said); return; }
  }
  const cmd = files.length ? undefined : /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) {
    if (COMMANDS[cmd] === "stop") stopAllWork(bot.id);
    await say(commandAnswer(bot, COMMANDS[cmd]));
    audit(bot.userId, "channel", `${bot.name}: iMessage !${cmd}`, bot.id);
    return;
  }
  const attachments: Attachment[] = [];
  for (const a of files.slice(0, 10)) {
    try {
      const bytes = await download(botId, s, a);
      const name = String(a.transferName || a.fileName || a.name || `imessage-${a.guid}`).replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
      attachments.push({ ...storeBytes(bot.id, "uploads", name, bytes), mime: String(a.mimeType ?? a.mime ?? "") || "application/octet-stream" });
      audit(bot.userId, "channel", `${bot.name}: iMessage file received (${name})`, bot.id);
    } catch (err) {
      await say(chText(loc, err instanceof RangeError ? "This file is over 16 MB: send it from the app instead." : "I could not get this file. Try again, or send it from the app."));
      return;
    }
  }
  const sink = sinkTo(botId, chatGuid);
  if (!sink) return;
  if (s.info.ownerChatGuid !== chatGuid) patchInfo(botId, { ownerChatGuid: chatGuid });
  const out = ownerMessage(bot, "imessage", text, attachments, sink);
  if (out.paused) await say(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
  else keepTyping(botId, chatGuid);
}

// ── The poll loop ────────────────────────────────────────────────────────────────────────────────────────────────

interface Poll { stopped: boolean; online: boolean; tries: number; seen: Set<string>; seeded: boolean }
const polls = new Map<string, Poll>();

async function pollOnce(botId: string, p: Poll) {
  const s = load(botId);
  if (!s) return;
  const r = await rest(botId, s, "GET", "/api/v1/message?limit=25&sort=DESC");
  const list: BbMessage[] = Array.isArray(r?.data) ? r.data : [];
  p.online = true;
  if (s.info.error) patchInfo(botId, { error: null });
  // Oldest first; the first pass only seeds what is already there (no replaying the Mac's history).
  for (const msg of [...list].reverse()) {
    const guid = typeof msg.guid === "string" ? msg.guid : null;
    if (guid) {
      if (p.seen.has(guid)) continue;
      p.seen.add(guid);
      if (p.seen.size > 2000) p.seen.delete(p.seen.values().next().value!);
      if (msg.isFromMe) rememberSent(guid);
    }
    if (!p.seeded) continue;
    await handleMessage(botId, msg).catch((err) => console.error("[imessage message]", (err as Error).message));
  }
  p.seeded = true;
}

async function loop(botId: string, p: Poll) {
  while (!p.stopped) {
    const s = load(botId);
    if (!s || !bots.byId(botId)) { stopPoll(botId); return; }
    try {
      await pollOnce(botId, p);
      p.tries = 0;
    } catch (err) {
      if (p.stopped) return;
      p.online = false;
      patchInfo(botId, { error: (err as Error).message.slice(0, 200) });
      p.tries = Math.min(p.tries + 1, 6);
      await wait(Math.min(60_000, Number(process.env.CHANNEL_RETRY_MS ?? 1000) * 2 ** p.tries));
    }
    if (!p.stopped) await wait(pollMs());
  }
}

function startPoll(botId: string) {
  stopPoll(botId);
  const p: Poll = { stopped: false, online: false, tries: 0, seen: new Set(), seeded: false };
  polls.set(botId, p);
  void loop(botId, p);
}
function stopPoll(botId: string) {
  const p = polls.get(botId);
  if (!p) return;
  p.stopped = true;
  polls.delete(botId);
}

/** The service's address as typed, checked: who may use a private one, https on the internet (like Signal). */
async function serviceOf(raw: string, userId: string): Promise<{ service: string; local: boolean }> {
  const typed = raw.trim().replace(/(?<!\/)\/+$/, "");
  const bad = () => new ImessageError("Enter the address of the BlueBubbles service (for example https://my-mac.example.com).");
  if (!typed) throw bad();
  let url: URL;
  try { url = new URL(/^[a-z][\w+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`); } catch { throw bad(); }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) throw bad();
  const service = `${url.origin}${url.pathname}`.replace(/(?<!\/)\/+$/, "");
  let local = false;
  try { await assertPublicUrl(url.origin); } catch (err) {
    if (!(err instanceof BlockedAddressError)) throw new ImessageError("Could not reach the iMessage service ({why}).", { why: url.host });
    if (!isOperator(userId)) throw new ImessageError("The iMessage service is on a private network: only the owner of this server can connect one. Use a public https:// address instead.");
    local = true;
  }
  if (!local && url.protocol !== "https:" && process.env.ALLOW_PRIVATE_FETCH !== "1" && process.env.ALLOW_PRIVATE_FETCH !== "true") {
    throw new ImessageError("An iMessage service on the internet must use an https:// address.");
  }
  return { service, local };
}

export const imessage = {
  status(bot: BotRecord): ImessageChannelStatus {
    const i = infoOf(bot.id);
    return { connected: !!i, service: i?.service ?? null, linked: !!i?.ownerAddress, linkCode: i && !i.ownerAddress ? i.linkCode : null, online: !!polls.get(bot.id)?.online, error: i?.error ?? null };
  },
  /** Checks the service (GET /api/v1/ping), seals its password, then starts polling. */
  async connect(bot: BotRecord, raw: { service?: unknown; password?: unknown }): Promise<ImessageChannelStatus> {
    const password = String(raw.password ?? "");
    if (!password.trim()) throw new ImessageError("Enter the BlueBubbles server password.");
    const { service, local } = await serviceOf(String(raw.service ?? ""), bot.userId);
    const origin = local ? new URL(service).origin : undefined;
    const reach = (err: unknown) => {
      if (err instanceof ImessageError && err.status) throw new ImessageError("This address does not answer like a BlueBubbles server ({why}).", { why: err.message });
      throw new ImessageError("Could not reach the iMessage service ({why}).", { why: new URL(service).host });
    };
    let ping: any;
    try {
      const res = await guardedFetch(`${service}/api/v1/ping?password=${encodeURIComponent(password)}`, {
        privateOrigin: origin, signal: AbortSignal.timeout(15_000),
      });
      const text = await firstText(res).catch(() => "");
      try { ping = text ? JSON.parse(text) : null; } catch { ping = null; }
      if (!res.ok || ping?.status !== 200) throw new ImessageError("This address does not answer like a BlueBubbles server ({why}).", { why: `HTTP ${res.status}` }, res.status);
    } catch (err) { reach(err); }
    channelStore.set(bot.id, "imessage", { password } satisfies Secret, {
      service, local, ownerAddress: null, ownerChatGuid: null, linkCode: newLinkCode(), error: null,
    } satisfies Info);
    audit(bot.userId, "channel", `${bot.name}: iMessage connected (service ${new URL(service).host})`, bot.id);
    startPoll(bot.id);
    return imessage.status(bot);
  },
  disconnect(bot: BotRecord) {
    stopPoll(bot.id);
    channelStore.remove(bot.id, "imessage");
    asked.delete(bot.id);
    audit(bot.userId, "channel", `${bot.name}: iMessage disconnected`, bot.id);
  },
  start() {
    for (const id of channelStore.botsWith("imessage")) if (bots.byId(id)) startPoll(id);
    onTurnEvent((e) => {
      const info = infoOf(e.bot.id);
      if (!info?.ownerChatGuid || !polls.get(e.bot.id)) return;
      if (e.type === "reply" && ownerWindowOf(e.bot.id) === "imessage") return;
      if (e.type === "reply" && !phonesWanted(e.runId)) return;
      const loc = users.localeOf(e.bot.userId);
      void (async () => {
        if (e.type === "waiting") {
          const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
          const hint = !e.approvalId ? "" : answerable ? chText(loc, "Answer “yes” or “no” (as a reply to this message if several questions wait).") : chText(loc, "🔒 Answer in the app.");
          const guid = await post(e.bot.id, info.ownerChatGuid!, `⏳ ${e.text}${hint ? `\n${hint}` : ""}`, { botId: e.bot.id });
          if (answerable) asked.set(e.bot.id, [...(asked.get(e.bot.id) ?? []), { approvalId: e.approvalId!, guid }].slice(-20));
          return;
        }
        await post(e.bot.id, info.ownerChatGuid!, e.text, { botId: e.bot.id });
      })().catch((err) => console.error("[imessage notify]", (err as Error).message));
    });
  },
  stopAll() { for (const id of [...polls.keys()]) stopPoll(id); },
  /** The owner's conversation with the bot's number, for a routine's result (routinedelivery.ts); false when not linked. */
  async toOwner(bot: BotRecord, text: string): Promise<boolean> {
    const info = infoOf(bot.id);
    if (!info?.ownerChatGuid) return false;
    return (await post(bot.id, info.ownerChatGuid, text, { botId: bot.id })) !== null;
  },
};

// A group's replies go back to the group (no join step: the Mac already sees its account's chats).
registerGroupSink("imessage", (bot, g) => (load(bot.id) ? { text: async (t: string) => { await post(bot.id, g.chatId, t, { botId: bot.id }); } } : null));
// « Renvoyer » sends the kept text again to the same conversation; throws while the service refuses.
registerResender("imessage", async (bot, target, text) => {
  const s = load(bot.id);
  if (!s) throw new ImessageError("iMessage is not connected.");
  for (const part of splitMessage(text, MAX_TEXT)) {
    await rest(bot.id, s, "POST", "/api/v1/message/text", { chatGuid: target.chat, tempGuid: `temp-${randomUUID()}`, message: part, text: part });
  }
});
// An approved person's replies go to their conversation; they hear when the owner approves them.
registerContactSink("imessage", (bot, c: ContactRecord) => (c.replyTo ? sinkTo(bot.id, c.replyTo) : null));
onApproved("imessage", (bot, c) => { if (c.replyTo) void sinkTo(bot.id, c.replyTo)?.text(chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name })); });
