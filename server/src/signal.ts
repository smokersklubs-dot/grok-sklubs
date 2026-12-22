/**
 * Signal as a channel to talk to a bot. Signal has no bot API: Sklubot talks over HTTP to a separate signal-cli REST
 * service that the owner runs himself (the bbernhard/signal-cli-rest-api container, next to Sklubot). signal-cli is
 * GPL: it stays a separate process reached over HTTP, none of its code is in Sklubot. The owner types the service's
 * address (e.g. http://signal-api:8080) and the bot's own phone number (E.164), registered or linked in that service by
 * the owner himself; the service handles Signal's encryption. Modelled on matrix.ts: the owner links his Signal account
 * by sending the code from the Sklubot screen to the bot's number; Signal has no buttons, so approval questions ask the
 * owner to answer « oui » / « non » (owner only, never a payment, a vault value or the owner's computer: telegram.ts
 * privateApproval, channelrelay.ts answerApproval); files the owner sends reach the bot's library and files the bot
 * attaches go back; long replies are split; "typing…" while the bot works. Anyone else who writes to the bot's number
 * gets an access code (channelaccess.ts) and, once approved, talks to it as a member (channelrelay.ts). A Signal group
 * is a group (channelgroups.ts): the bot joins it and answers there only once the owner turned it on in Sklubot, when
 * mentioned or replied to (or every message, if set).
 *
 * The service's address is usually on the private Docker network (http://signal-api:8080), which guardedFetch refuses.
 * Narrow exception: a private address is accepted only when the bot's owner is the server's owner or an operator
 * (hosted.ts isOperator), and then only for that exact origin (net.ts privateOrigin); anyone else must give a public
 * https:// address. The service has no secret of its own (it must stay on the private network, docs/CANAUX.md).
 *
 * signal-cli REST API only, as documented (README and Swagger, https://github.com/bbernhard/signal-cli-rest-api,
 * https://bbernhard.github.io/signal-cli-rest-api/ — src/docs/swagger.json, doc/EXAMPLES.md):
 *  - GET /v1/about → { versions, version, mode, build, capabilities } (client.About); errors are { error } (api.Error).
 *  - GET /v1/accounts → the numbers registered or linked in the service: client.Account { number, aci } (older
 *    versions answer plain strings; both are read).
 *  - GET /v1/receive/{number}?timeout=<seconds> (default 1): in normal / native mode a GET answering an array of
 *    data.Message { account, envelope }; in json-rpc mode a WebSocket sending one data.Message per text frame
 *    (README « Execution Modes », EXAMPLES « Receive messages », Swagger description of /v1/receive).
 *    receive.MessageEnvelope: source, sourceNumber, sourceUuid, sourceName, timestamp, dataMessage (message, timestamp,
 *    attachments [{ id, contentType, filename, size }], groupInfo { groupId, groupName }, mentions [{ number, uuid,
 *    start, length }], quote { id, authorNumber, authorUuid }, reaction, remoteDelete…), syncMessage, receiptMessage,
 *    typingMessage, editMessage (not answered).
 *  - POST /v2/send { number, recipients: [number | ACI UUID | group id], message, base64_attachments:
 *    ["data:<MIME>;filename=<NAME>;base64,<DATA>"], quote_timestamp, quote_author, quote_message } → 201 with
 *    [{ timestamp }] (data.SendMessageResponse; a single object is read too).
 *  - PUT / DELETE /v1/typing-indicator/{number} { recipient } (api.TypingIndicatorRequest).
 *  - GET /v1/attachments/{attachment} (the bytes), DELETE /v1/attachments/{attachment} once stored.
 *  - GET /v1/groups/{number} → client.GroupEntry { id (the "group.…" id to send to), internal_id (the groupId of a
 *    received message), name, member }; POST /v1/groups/{number}/{groupid}/join.
 * Long texts: signal-cli sends a body over 2,000 characters as a "long text" attachment (signal-cli CHANGELOG 0.11.5,
 * read back whole since 0.14.0); replies are split at 2,000 characters so every part is a plain message on any version.
 * Not used (not needed, or not confirmed by the docs): reactions as status signs, read receipts, the styled text mode,
 * registering or linking the number (the owner does it in the service), any token in front of the service.
 */
import { getLive } from "./bus.js";
import { onTurnEvent } from "./agent/loop.js";
import { assertPublicUrl, BlockedAddressError, guardedFetch } from "./net.js"; import { ANSWER_BYTES, firstBytes, firstText } from "./textdecode.js";
import { newLinkCode, onApproved, type ContactRecord } from "./channelaccess.js";
import { answerApproval, groupSaid, ownerMessage, ownerWindowOf, registerContactSink, splitMessage, strangerMessage, type Sink } from "./channelrelay.js";
import { groups, onGroupsChanged, registerGroupSink } from "./channelgroups.js";
import { channelStore } from "./channelstore.js";
import { chText } from "./channeltext.js";
import type { SignalChannelStatus } from "./channeltypes.js";
import { storeBytes } from "./computer.js";
import { isOperator } from "./hosted.js";
import { commandAnswer, onlyInApp, privateApproval } from "./telegram.js";
import { approvals, audit, bots, users, type BotRecord } from "./store.js";
import type { Attachment, Locale } from "./shared.js";
import { stopAllWork } from "./channelstatus.js";
import { failedSend, registerResender } from "./channelresend.js"; import { phonesWanted } from "./routinedelivery.js";

/** The service has no secret: an empty sealed record keeps the same storage as the other channels. */
type Secret = Record<string, never>;
interface Info {
  service: string; number: string; aci: string | null; local: boolean;
  ownerNumber: string | null; ownerUuid: string | null; ownerDm: string | null; linkCode: string | null; error: string | null;
}
type Loaded = { secret: Secret; info: Info };

/** Characters per message (see the header: longer bodies would go as a "long text" attachment). */
const MAX_TEXT = 2000;
const MAX_DOWNLOAD = 20 * 1024 * 1024;
const MAX_UPLOAD = 20 * 1024 * 1024;
const receiveTimeout = () => Math.max(1, Math.min(60, Number(process.env.SIGNAL_RECEIVE_TIMEOUT_S ?? 10)));
const E164 = /^\+[1-9]\d{6,14}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const privateFetchAllowed = () => process.env.ALLOW_PRIVATE_FETCH === "1" || process.env.ALLOW_PRIVATE_FETCH === "true";

/** A refusal from the service or from the form, said in the owner's language (channeltext.ts, lang/*.ts). */
export class SignalError extends Error {
  constructor(message: string, readonly vars: Record<string, string> = {}, readonly status = 0) { super(message); }
  said(locale: Locale | undefined) { return chText(locale, this.message, this.vars); }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const load = (botId: string) => channelStore.get<Secret, Info>(botId, "signal");
const patch = (botId: string, change: (i: Info) => Info) => channelStore.patch<Info>(botId, "signal", change);

/** The one origin allowed on a private network: the owner's service, while its bot's owner may still use one. */
function privateOriginOf(botId: string, info: Info): string | undefined {
  if (!info.local) return undefined;
  const bot = bots.byId(botId);
  return bot && isOperator(bot.userId) ? new URL(info.service).origin : undefined;
}

async function rest<T = any>(service: string, privateOrigin: string | undefined, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await guardedFetch(`${service}${path}`, {
    method, headers: body !== undefined ? { "content-type": "application/json" } : {}, privateOrigin,
    body: body === undefined ? undefined : JSON.stringify(body), signal: signal ?? AbortSignal.timeout(60_000),
  });
  const text = await firstText(res, ANSWER_BYTES).catch(() => "");
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw new SignalError(data?.error ? `${String(data.error).trim().slice(0, 200)} (${res.status})` : `Signal service answered ${res.status}`, {}, res.status);
  return data as T;
}
const call = <T = any>(botId: string, s: Loaded, method: string, path: string, body?: unknown, signal?: AbortSignal) =>
  rest<T>(s.info.service, privateOriginOf(botId, s.info), method, path, body, signal);

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Timestamps of the messages the bot sent (a quote of one of them in a group calls the bot), in memory. */
const sentByBot = new Set<number>();
const remember = (ts: number | null) => { if (!ts) return; sentByBot.add(ts); if (sentByBot.size > 5000) sentByBot.delete(sentByBot.values().next().value!); };
interface Quote { ts: number; author: string; text: string }

async function sendRaw(botId: string, s: Loaded, to: string, message: string, extra: Record<string, unknown> = {}): Promise<number | null> {
  const r = await call<unknown>(botId, s, "POST", "/v2/send", { number: s.info.number, recipients: [to], message, ...extra });
  const first = (Array.isArray(r) ? r[0] : r) as { timestamp?: string | number } | null;
  const ts = Number(first?.timestamp ?? 0) || null;
  remember(ts);
  return ts;
}

interface PostOptions { quote?: Quote; botId?: string }
/**
 * Sends a reply as plain text (Signal shows the Markdown as written), split under MAX_TEXT characters. With `botId`,
 * the parts that could not go out are kept with « Renvoyer » (channelresend.ts). The last part's timestamp, or null.
 */
async function post(botId: string, s: Loaded, to: string, text: string, o: PostOptions = {}): Promise<number | null> {
  let last: number | null = null;
  const parts = splitMessage(text, MAX_TEXT);
  for (const [i, part] of parts.entries()) {
    const q = o.quote && i === 0 ? { quote_timestamp: o.quote.ts, quote_author: o.quote.author, quote_message: o.quote.text.slice(0, 200) } : {};
    const ts = await sendRaw(botId, s, to, part, q).catch((err) => { console.error("[signal send]", (err as Error).message); return undefined; });
    if (ts === undefined) { const bot = o.botId ? bots.byId(o.botId) : null; if (bot) failedSend(bot, "signal", { chat: to }, parts.slice(i).join("\n\n")); return last; }
    last = ts ?? last;
  }
  return last;
}

async function upload(botId: string, s: Loaded, to: string, a: Pick<Attachment, "name" | "mime">, bytes: Buffer): Promise<boolean> {
  if (bytes.length > MAX_UPLOAD || !bytes.length) return false;
  const mime = (a.mime || "application/octet-stream").replace(/[;,\s]/g, "");
  const name = a.name.replace(/[;,\s]/g, "_").slice(0, 200) || "file";
  await sendRaw(botId, s, to, "", { base64_attachments: [`data:${mime};filename=${name};base64,${bytes.toString("base64")}`] });
  return true;
}

function sinkTo(botId: string, to: string): Sink | null {
  if (!load(botId)) return null;
  return {
    text: async (t) => { const s = load(botId); if (s) await post(botId, s, to, t, { botId }); },
    file: async (a, bytes) => { const s = load(botId); return s ? upload(botId, s, to, a, bytes) : false; },
  };
}

/** "typing…" in the conversation while the bot works (renewed every 8 s), at most 10 minutes; stopped when it is done. */
function keepTyping(botId: string, to: string) {
  const started = Date.now();
  const tick = () => {
    const s = load(botId);
    if (!s) return;
    const path = `/v1/typing-indicator/${enc(s.info.number)}`;
    if (Date.now() - started > 10 * 60_000 || (Date.now() - started > 8000 && !getLive(botId).running)) { void call(botId, s, "DELETE", path, { recipient: to }).catch(() => {}); return; }
    void call(botId, s, "PUT", path, { recipient: to }).catch(() => {});
    setTimeout(tick, 8000).unref();
  };
  tick();
}

// ── Groups ───────────────────────────────────────────────────────────────────────────────────────────────────────
interface GroupEntry { id?: string; internal_id?: string; name?: string; member?: boolean }
const groupCache = new Map<string, { at: number; list: GroupEntry[] }>();
async function groupList(botId: string, s: Loaded, fresh = false): Promise<GroupEntry[]> {
  const hit = groupCache.get(botId);
  if (hit && !fresh && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const list = await call<GroupEntry[]>(botId, s, "GET", `/v1/groups/${enc(s.info.number)}`);
  const clean = Array.isArray(list) ? list.filter((g) => typeof g?.id === "string") : [];
  groupCache.set(botId, { at: Date.now(), list: clean });
  return clean;
}
/** The group a received message belongs to (its groupId is the entry's internal_id); looked up again once if unknown. */
async function groupOf(botId: string, s: Loaded, internalId: string): Promise<GroupEntry | null> {
  const find = (l: GroupEntry[]) => l.find((g) => g.internal_id === internalId || g.id === internalId) ?? null;
  return find(await groupList(botId, s)) ?? find(await groupList(botId, s, true));
}
async function joinGroup(botId: string, s: Loaded, g: GroupEntry, why: string) {
  await call(botId, s, "POST", `/v1/groups/${enc(s.info.number)}/${enc(g.id!)}/join`);
  groupCache.delete(botId);
  const bot = bots.byId(botId);
  if (bot) audit(bot.userId, "channel", `${bot.name}: Signal group joined (${why})`, bot.id);
}
/** A group the bot is invited to (not a member yet): joined when the owner turned it on, else it waits in « Groupes ». */
async function invitedTo(bot: BotRecord, s: Loaded, g: GroupEntry, from: { id: string; name: string }, byOwner: boolean) {
  const known = groups.list(bot.id).find((x) => x.channel === "signal" && x.chatId === g.id);
  if (known?.status === "allowed" || byOwner) { await joinGroup(bot.id, s, g, known?.status === "allowed" ? "group turned on" : "invited by the owner"); return; }
  if (known) return;
  await groupSaid(bot, "signal", { chatId: g.id!, chatName: String(g.name ?? ""), sender: from, isOwner: false, text: "", addressed: true, hasFile: false }, async () => {});
}

// ── Receiving ────────────────────────────────────────────────────────────────────────────────────────────────────
interface SignalAttachment { id?: string; contentType?: string; filename?: string | null; size?: number }
interface DataMessage {
  timestamp?: number; message?: string | null; attachments?: SignalAttachment[]; groupInfo?: { groupId?: string; groupName?: string };
  mentions?: { number?: string | null; uuid?: string | null }[]; quote?: { id?: number; authorNumber?: string | null; authorUuid?: string | null };
  reaction?: unknown; remoteDelete?: unknown; sticker?: unknown; isExpirationUpdate?: boolean; groupCallUpdate?: unknown;
}
interface Envelope { source?: string; sourceNumber?: string | null; sourceUuid?: string | null; sourceName?: string; timestamp?: number; dataMessage?: DataMessage }
interface Received { account?: string; envelope?: Envelope; error?: string }

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};
/** The words that answer an approval question (Signal has no buttons): yes / no in the languages Sklubot speaks. */
const YES = new Set(["oui", "o", "yes", "y", "si", "sí", "ja", "sim", "是", "好"]);
const NO = new Set(["non", "n", "no", "nein", "não", "nao", "否", "不"]);
const answerWord = (text: string): boolean | null => {
  const w = text.trim().toLowerCase().replace(/(?<![.!。！\s])[.!。！\s]+$/u, "");
  return YES.has(w) ? true : NO.has(w) ? false : null;
};

/** Approval questions posted to the owner and still open, with the timestamp of the message that asked each one. */
const asked = new Map<string, { approvalId: string; ts: number | null }[]>();
/** The last message that called the bot in a group (its reply quotes it). */
const lastCall = new Map<string, Quote>();

async function download(botId: string, s: Loaded, a: SignalAttachment): Promise<Buffer> {
  if (Number(a.size ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  if (!a.id) throw new SignalError("no attachment id");
  const p = privateOriginOf(botId, s.info);
  const res = await guardedFetch(`${s.info.service}/v1/attachments/${enc(a.id)}`, { privateOrigin: p, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new SignalError(`file ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  const bytes = await firstBytes(res, MAX_DOWNLOAD + 1);
  if (bytes.length > MAX_DOWNLOAD) throw new RangeError("too large");
  // Stored in the bot's library: the service's copy is removed.
  void call(botId, s, "DELETE", `/v1/attachments/${enc(a.id)}`).catch(() => {});
  return bytes;
}

/** The owner answered « oui » / « non »: the question they quoted, else the latest one still open. */
function answerAsked(bot: BotRecord, allow: boolean, quoted: number): string | null {
  const open = (asked.get(bot.id) ?? []).filter((x) => approvals.byId(x.approvalId)?.status === "pending");
  asked.set(bot.id, open);
  const q = open.find((x) => x.ts && x.ts === quoted) ?? open.at(-1);
  if (!q) return null;
  asked.set(bot.id, open.filter((x) => x !== q));
  return answerApproval(bot, q.approvalId, allow, "Signal", privateApproval);
}

async function handleGroupMessage(bot: BotRecord, s: Loaded, dm: DataMessage, from: { id: string; name: string; address: string }, isOwner: boolean, ts: number) {
  const g = await groupOf(bot.id, s, String(dm.groupInfo!.groupId));
  if (!g?.id) return;
  if (g.member === false) { await invitedTo(bot, s, g, { id: from.id, name: from.name }, isOwner); return; }
  const self = (n?: string | null, u?: string | null) => (!!n && n === s.info.number) || (!!u && !!s.info.aci && u === s.info.aci);
  const mentioned = (dm.mentions ?? []).some((m) => self(m.number, m.uuid)) || self(dm.quote?.authorNumber, dm.quote?.authorUuid) || sentByBot.has(Number(dm.quote?.id ?? 0));
  // A mention is an object replacement character in the text (receive.Mention start / length).
  const text = String(dm.message ?? "").replace(/￼/g, "").trim();
  const quote: Quote = { ts, author: from.address, text };
  const said = await groupSaid(bot, "signal", {
    chatId: g.id, chatName: String(g.name ?? dm.groupInfo?.groupName ?? ""), sender: { id: from.id, name: from.name },
    isOwner, text, addressed: mentioned, hasFile: (dm.attachments ?? []).length > 0,
  }, (t) => post(bot.id, s, g.id!, t, { quote }));
  if (said === "taken") { lastCall.set(`${bot.id}:${g.id}`, quote); keepTyping(bot.id, g.id); }
}

export async function handleReceived(botId: string, msg: Received) {
  const bot = bots.byId(botId);
  const s = load(botId);
  const env = msg?.envelope;
  if (!bot || !s || !env || (msg.account && msg.account !== s.info.number)) return;
  const dm = env.dataMessage;
  // Only messages: receipts, typing, calls, stories, edits and what the account's other devices sent are not answered.
  if (!dm || dm.reaction || dm.remoteDelete || dm.sticker || dm.isExpirationUpdate || dm.groupCallUpdate) return;
  const number = env.sourceNumber || (E164.test(String(env.source ?? "")) ? String(env.source) : null);
  const uuid = env.sourceUuid || (UUID.test(String(env.source ?? "")) ? String(env.source) : null);
  if (!number && !uuid) return;
  if ((number && number === s.info.number) || (uuid && s.info.aci && uuid === s.info.aci)) return;
  const id = number ?? uuid!;
  const address = number ?? uuid!; // signal-cli sends to a phone number or to the ACI UUID of the sender
  const who = String(env.sourceName ?? "").trim() || id;
  const loc = users.localeOf(bot.userId);
  const isOwner = !!s.info.ownerDm && ((!!number && number === s.info.ownerNumber) || (!!uuid && uuid === s.info.ownerUuid));
  const ts = Number(dm.timestamp ?? env.timestamp ?? 0);
  if (dm.groupInfo?.groupId) { await handleGroupMessage(bot, s, dm, { id, name: who, address }, isOwner, ts); return; }
  const files = (dm.attachments ?? []).filter((a) => a?.id);
  const text = String(dm.message ?? "").trim();
  if (!text && !files.length) return;
  const reply = (t: string) => post(botId, s, address, t);
  if (!s.info.ownerDm) {
    const code = text.replace(/^[!/]?start\s+/i, "").trim().toUpperCase();
    if (s.info.linkCode && code === s.info.linkCode) {
      patch(botId, (i) => ({ ...i, ownerNumber: number, ownerUuid: uuid, ownerDm: address, linkCode: null }));
      audit(bot.userId, "channel", `${bot.name}: Signal linked`, bot.id);
      await reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    } else await reply(chText(loc, "🔒 To link this bot, send the code shown in Sklubot."));
    return;
  }
  if (!isOwner) { await strangerMessage(bot, "signal", { id, name: who, replyTo: address }, text, files.length > 0, reply); return; }
  const say = (t: string) => post(botId, s, address, t);
  const yes = files.length ? null : answerWord(text);
  if (yes !== null) {
    const said = answerAsked(bot, yes, Number(dm.quote?.id ?? 0));
    if (said) { await say(said); return; }
  }
  const cmd = files.length ? undefined : /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); await say(commandAnswer(bot, COMMANDS[cmd])); audit(bot.userId, "channel", `${bot.name}: Signal !${cmd}`, bot.id); return; }
  const attachments: Attachment[] = [];
  for (const a of files.slice(0, 10)) {
    try {
      const bytes = await download(botId, s, a);
      const name = String(a.filename || `signal-${a.id}`).replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
      attachments.push({ ...storeBytes(bot.id, "uploads", name, bytes), mime: String(a.contentType ?? "") || "application/octet-stream" });
      audit(bot.userId, "channel", `${bot.name}: Signal file received (${name})`, bot.id);
    } catch (err) {
      await say(chText(loc, err instanceof RangeError ? "This file is over 20 MB: send it from the app instead." : "I could not get this file. Try again, or send it from the app."));
      return;
    }
  }
  const sink = sinkTo(botId, address);
  if (!sink) return;
  if (s.info.ownerDm !== address) patch(botId, (i) => ({ ...i, ownerDm: address }));
  const out = ownerMessage(bot, "signal", text, attachments, sink);
  if (out.paused) await say(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
  else keepTyping(bot.id, address);
}

// ── The receive loop ─────────────────────────────────────────────────────────────────────────────────────────────
interface Poll { stopped: boolean; ctrl: AbortController | null; ws: WebSocket | null; online: boolean; tries: number }
const polls = new Map<string, Poll>();

/** Groups the bot was invited to while Sklubot was away: shown in « Groupes », or joined when already turned on. */
async function scanInvites(botId: string, s: Loaded) {
  const bot = bots.byId(botId);
  if (!bot) return;
  for (const g of await groupList(botId, s, true)) if (g.member === false) await invitedTo(bot, s, g, { id: "", name: "" }, false).catch(() => {});
}

const handleAll = async (botId: string, list: unknown) => {
  for (const m of Array.isArray(list) ? list : [list]) await handleReceived(botId, m as Received).catch((err) => console.error("[signal message]", (err as Error).message));
};

/** json-rpc mode: one WebSocket; resolves when it closes (the loop then opens it again). */
function listen(botId: string, s: Loaded, p: Poll): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = `${s.info.service.replace(/^http/, "ws")}/v1/receive/${enc(s.info.number)}`;
    const ws = new WebSocket(url);
    p.ws = ws;
    let chain = Promise.resolve();
    ws.addEventListener("open", () => { p.online = true; p.tries = 0; if (load(botId)?.info.error) patch(botId, (i) => ({ ...i, error: null })); });
    ws.addEventListener("message", (m) => {
      let data: Received | Received[];
      try { data = JSON.parse(String(m.data)); } catch { return; }
      if (!Array.isArray(data) && data?.error && !data.envelope) { patch(botId, (i) => ({ ...i, error: String(data.error).slice(0, 200) })); return; }
      chain = chain.then(() => handleAll(botId, data)); // one message after the other, as in the polling mode
    });
    ws.addEventListener("close", () => { if (p.ws === ws) p.ws = null; p.online = false; resolve(); });
    ws.addEventListener("error", () => { if (ws.readyState !== WebSocket.OPEN) reject(new SignalError("Signal service WebSocket refused")); });
  });
}

async function loop(botId: string, p: Poll) {
  let mode: "poll" | "socket" | null = null;
  while (!p.stopped) {
    const s = load(botId);
    if (!s || !bots.byId(botId)) { stopPoll(botId); return; }
    try {
      if (!mode) {
        const about = await call<{ mode?: string }>(botId, s, "GET", "/v1/about");
        mode = String(about?.mode ?? "").startsWith("json-rpc") ? "socket" : "poll";
        await scanInvites(botId, s).catch(() => {});
      }
      if (mode === "socket") {
        // The address is checked like any outgoing request, unless it is the owner's own local service.
        if (!privateOriginOf(botId, s.info)) await assertPublicUrl(s.info.service);
        await listen(botId, s, p);
        if (p.stopped) return;
        mode = null;
        p.tries = Math.min(p.tries + 1, 6);
        await wait(Math.min(60_000, Number(process.env.CHANNEL_RETRY_MS ?? 1000) * 2 ** p.tries));
        continue;
      }
      p.ctrl = new AbortController();
      const t = receiveTimeout();
      const list = await call<Received[]>(botId, s, "GET", `/v1/receive/${enc(s.info.number)}?timeout=${t}`, undefined, AbortSignal.any([p.ctrl.signal, AbortSignal.timeout((t + 90) * 1000)]));
      if (p.stopped) return;
      p.online = true;
      p.tries = 0;
      if (s.info.error) patch(botId, (i) => ({ ...i, error: null }));
      await handleAll(botId, list ?? []);
    } catch (err) {
      if (p.stopped) return;
      p.online = false;
      mode = null;
      patch(botId, (i) => ({ ...i, error: (err as Error).message.slice(0, 200) }));
      p.tries = Math.min(p.tries + 1, 6);
      await wait(Math.min(60_000, Number(process.env.CHANNEL_RETRY_MS ?? 1000) * 2 ** p.tries));
    }
  }
}

function startPoll(botId: string) {
  stopPoll(botId);
  const p: Poll = { stopped: false, ctrl: null, ws: null, online: false, tries: 0 };
  polls.set(botId, p);
  void loop(botId, p);
}
function stopPoll(botId: string) {
  const p = polls.get(botId);
  if (!p) return;
  p.stopped = true;
  p.online = false;
  p.ctrl?.abort();
  p.ws?.close();
  polls.delete(botId);
}

/** The service's address as typed (http://signal-api:8080), checked: who may use a private one, https on the internet. */
async function serviceOf(raw: string, userId: string): Promise<{ service: string; local: boolean }> {
  const typed = raw.trim().replace(/(?<!\/)\/+$/, "");
  const bad = () => new SignalError("Enter the address of the Signal service (for example http://signal-api:8080).");
  if (!typed) throw bad();
  let url: URL;
  try { url = new URL(/^[a-z][\w+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`); } catch { throw bad(); }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) throw bad();
  const service = `${url.origin}${url.pathname}`.replace(/(?<!\/)\/+$/, "");
  let local = false;
  try { await assertPublicUrl(url.origin); } catch (err) {
    if (!(err instanceof BlockedAddressError)) throw new SignalError("Could not reach the Signal service ({why}).", { why: url.host });
    if (!isOperator(userId)) throw new SignalError("The Signal service is on a private network: only the owner of this server can connect one. Use a public https:// address instead.");
    local = true;
  }
  if (!local && url.protocol !== "https:" && !privateFetchAllowed()) throw new SignalError("A Signal service on the internet must use an https:// address.");
  return { service, local };
}

export const signal = {
  status(bot: BotRecord): SignalChannelStatus {
    const i = channelStore.info<Info>(bot.id, "signal");
    return { connected: !!i, service: i?.service ?? null, number: i?.number ?? null, linked: !!i?.ownerDm, linkCode: i && !i.ownerDm ? i.linkCode : null, online: !!polls.get(bot.id)?.online, error: i?.error ?? null };
  },
  /** Checks the service (GET /v1/about) and that the number is registered there (GET /v1/accounts), then starts receiving. */
  async connect(bot: BotRecord, raw: { service?: unknown; number?: unknown }): Promise<SignalChannelStatus> {
    const number = String(raw.number ?? "").replace(/[\s.()-]/g, "").replace(/^00/, "+");
    if (!E164.test(number)) throw new SignalError("Enter the bot's Signal number in international format (for example +33600000000).");
    const { service, local } = await serviceOf(String(raw.service ?? ""), bot.userId);
    const origin = local ? new URL(service).origin : undefined;
    const reach = (err: unknown) => {
      if (err instanceof SignalError && err.status) throw new SignalError("This address does not answer like the signal-cli REST API ({why}).", { why: err.message });
      throw new SignalError("Could not reach the Signal service ({why}).", { why: new URL(service).host });
    };
    const about = await rest<{ versions?: unknown }>(service, origin, "GET", "/v1/about", undefined, AbortSignal.timeout(15_000)).catch(reach);
    if (!Array.isArray(about?.versions)) throw new SignalError("This address does not answer like the signal-cli REST API ({why}).", { why: "/v1/about" });
    const accounts = await rest<unknown[]>(service, origin, "GET", "/v1/accounts", undefined, AbortSignal.timeout(30_000)).catch(reach);
    const found = (Array.isArray(accounts) ? accounts : []).map((a) => (typeof a === "string" ? { number: a, aci: null } : (a as { number?: string; aci?: string | null })))
      .find((a) => a?.number === number);
    if (!found) throw new SignalError("The number {number} is not registered in this Signal service: register or link it there first.", { number });
    channelStore.set(bot.id, "signal", {} satisfies Secret, {
      service, number, aci: typeof found.aci === "string" && UUID.test(found.aci) ? found.aci : null, local,
      ownerNumber: null, ownerUuid: null, ownerDm: null, linkCode: newLinkCode(), error: null,
    } satisfies Info);
    audit(bot.userId, "channel", `${bot.name}: Signal number connected (service ${new URL(service).host})`, bot.id);
    startPoll(bot.id);
    return signal.status(bot);
  },
  disconnect(bot: BotRecord) {
    stopPoll(bot.id);
    channelStore.remove(bot.id, "signal");
    asked.delete(bot.id);
    groupCache.delete(bot.id);
    audit(bot.userId, "channel", `${bot.name}: Signal disconnected`, bot.id);
  },
  start() {
    for (const id of channelStore.botsWith("signal")) if (bots.byId(id)) startPoll(id);
    onTurnEvent((e) => {
      const s = load(e.bot.id);
      if (!s?.info.ownerDm) return;
      if (e.type === "reply" && ownerWindowOf(e.bot.id) === "signal") return;
      if (e.type === "reply" && !phonesWanted(e.runId)) return; // a routine's result goes where its owner chose (routinedelivery.ts)
      const loc = users.localeOf(e.bot.userId);
      void (async () => {
        if (e.type === "waiting") {
          const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
          const hint = !e.approvalId ? "" : answerable ? chText(loc, "Answer “yes” or “no” (as a reply to this message if several questions wait).") : chText(loc, "🔒 Answer in the app.");
          const ts = await post(e.bot.id, s, s.info.ownerDm!, `⏳ ${e.text}${hint ? `\n${hint}` : ""}`, { botId: e.bot.id });
          if (answerable) asked.set(e.bot.id, [...(asked.get(e.bot.id) ?? []), { approvalId: e.approvalId!, ts }].slice(-20));
          return;
        }
        await post(e.bot.id, s, s.info.ownerDm!, e.text, { botId: e.bot.id });
      })().catch((err) => console.error("[signal notify]", (err as Error).message));
    });
  },
  stopAll() { for (const id of [...polls.keys()]) stopPoll(id); },
  /** The owner's conversation with the bot's number, for a routine's result (routinedelivery.ts); false when not linked. */
  async toOwner(bot: BotRecord, text: string): Promise<boolean> {
    const s = load(bot.id);
    if (!s?.info.ownerDm) return false;
    return (await post(bot.id, s, s.info.ownerDm, text, { botId: bot.id })) !== null;
  },
};

// A group's replies go back to the group, quoting the message that called the bot; turning a group on joins it.
registerGroupSink("signal", (bot, g) => (load(bot.id) ? { text: async (t) => { const s = load(bot.id); if (s) await post(bot.id, s, g.chatId, t, { quote: lastCall.get(`${bot.id}:${g.chatId}`), botId: bot.id }); } } : null));
onGroupsChanged("signal", (botId) => {
  const s = load(botId);
  if (!s) return;
  const on = new Set(groups.list(botId).filter((g) => g.channel === "signal" && g.status === "allowed").map((g) => g.chatId));
  void groupList(botId, s, true).then((list) => { for (const g of list) if (g.member === false && on.has(g.id!)) void joinGroup(botId, s, g, "group turned on").catch(() => {}); }).catch(() => {});
});
// « Renvoyer » sends the kept text again to the same conversation; throws while the service refuses.
registerResender("signal", async (bot, target, text) => {
  const s = load(bot.id);
  if (!s) throw new SignalError("Signal is not connected");
  for (const part of splitMessage(text, MAX_TEXT)) await sendRaw(bot.id, s, target.chat, part);
});
// An approved person's replies go to their conversation with the bot's number; they hear when the owner approves them.
registerContactSink("signal", (bot, c: ContactRecord) => (c.replyTo ? sinkTo(bot.id, c.replyTo) : null));
onApproved("signal", (bot, c) => { if (c.replyTo) void sinkTo(bot.id, c.replyTo)?.text(chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name })); });
