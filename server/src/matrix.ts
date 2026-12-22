/**
 * Matrix as a channel to talk to a bot, through a Matrix account of the owner's own (any homeserver: its address and the
 * account's access token, typed in the bot's settings), over a long-poll sync (no public address needed). Modelled on
 * discord.ts: the owner links their Matrix user by sending the code from the Sklubot screen to the bot in a direct room;
 * Matrix has no buttons, so approval questions ask the owner to answer « oui » / « non » (owner only, never a payment, a
 * vault value or the owner's computer: telegram.ts privateApproval, channelrelay.ts answerApproval); files the owner
 * sends reach the bot's library and files the bot attaches go back; long replies are split; "typing…" while the bot
 * works. Anyone else who writes to the bot in a direct room gets an access code (channelaccess.ts) and, once approved,
 * talks to it as a member (channelrelay.ts). A room with more than two people is a group (channelgroups.ts): the bot
 * answers there only once the owner turned it on in Sklubot, when mentioned or replied to (or every message, if set).
 *
 * No end-to-end encryption (no olm/megolm library): the bot reads unencrypted rooms only. An encrypted message gets one
 * plain answer per room saying how to make an unencrypted room (docs/CANAUX.md).
 *
 * Invitations: the bot joins a room when the invite is a direct chat (is_direct on the invite's m.room.member event), when
 * the linked owner invited it, before any owner is linked (so the owner can link from a room they made without
 * encryption), or when the room is a group the owner turned on. Any other invitation shows as a group waiting for the
 * owner in Sklubot; turning it on makes the bot join.
 *
 * Official Matrix Client-Server API only (https://spec.matrix.org/latest/client-server-api/):
 *  - Authorization: Bearer <access token> (#using-access-tokens); errors are { errcode, error }, 401 M_UNKNOWN_TOKEN;
 *    429 M_LIMIT_EXCEEDED with retry_after_ms or a Retry-After header (#standard-error-response, #rate-limiting).
 *  - GET /.well-known/matrix/client → m.homeserver.base_url (#getwell-knownmatrixclient, #server-discovery).
 *  - GET /_matrix/client/v3/account/whoami → user_id, device_id (#get_matrixclientv3accountwhoami).
 *  - GET /_matrix/client/v3/sync with since, timeout (ms), an inline filter JSON (first character "{"), next_batch;
 *    rooms.join[id].timeline.events, rooms.invite[id].invite_state.events (#get_matrixclientv3sync, #filtering).
 *  - POST /_matrix/client/v3/join/{roomIdOrAlias} (#post_matrixclientv3joinroomidoralias); is_direct on the invite's
 *    m.room.member content (#mroommember, #direct-messaging).
 *  - PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId} → event_id; txnId only for idempotency, the same
 *    one when a request is retried (#put_matrixclientv3roomsroomidsendeventtypetxnid, #transaction-identifiers); an
 *    event is at most 65,536 bytes (#size-limits); msgtypes m.text, m.notice (never answered automatically: the bot
 *    ignores them and uses them for its own notices), m.file / m.image / m.audio / m.video with url, filename,
 *    info.mimetype, info.size (#mroommessage-msgtypes, #mnotice, #mfile); replies with m.relates_to.m.in_reply_to
 *    (#rich-replies); m.mentions.user_ids, and an empty m.mentions so the bot pings nobody (#user-and-room-mentions).
 *  - PUT /_matrix/client/v3/rooms/{roomId}/typing/{userId} { typing, timeout } (#put_matrixclientv3roomsroomidtypinguserid).
 *  - GET /_matrix/client/v3/rooms/{roomId}/joined_members → joined { user: { display_name } }
 *    (#get_matrixclientv3roomsroomidjoined_members); GET …/rooms/{roomId}/state/m.room.name/ → { name }
 *    (#get_matrixclientv3roomsroomidstateeventtypestatekey).
 *  - Media: POST /_matrix/media/v3/upload?filename= (body = the bytes, Content-Type) → content_uri (#post_matrixmediav3upload);
 *    GET /_matrix/client/v1/media/download/{serverName}/{mediaId}, authenticated, may redirect
 *    (#get_matrixclientv1mediadownloadservernamemediaid).
 *  - m.room.encrypted: an encrypted event (#mroomencrypted).
 * Every address can point at a local fake for tests (MATRIX_API_URL).
 */
import { getLive } from "./bus.js";
import { onTurnEvent } from "./agent/loop.js";
import { assertPublicUrl, BlockedAddressError, guardedFetch } from "./net.js"; import { ANSWER_BYTES, firstBytes, firstJson } from "./textdecode.js";
import { newLinkCode, onApproved, type ContactRecord } from "./channelaccess.js";
import { answerApproval, groupSaid, ownerMessage, ownerWindowOf, registerContactSink, splitMessage, strangerMessage, type Sink } from "./channelrelay.js";
import { groups, onGroupsChanged, registerGroupSink } from "./channelgroups.js";
import { channelStore } from "./channelstore.js";
import { chText } from "./channeltext.js";
import type { MatrixChannelStatus } from "./channeltypes.js";
import { storeBytes } from "./computer.js";
import { commandAnswer, onlyInApp, privateApproval } from "./telegram.js";
import { approvals, audit, bots, users, type BotRecord } from "./store.js";
import type { Attachment, Locale } from "./shared.js";
import { stopAllWork } from "./channelstatus.js";
import { failedSend, registerResender } from "./channelresend.js"; import { phonesWanted } from "./routinedelivery.js";

interface Secret { token: string }
interface Info { homeserver: string; botUserId: string; ownerId: string | null; ownerDm: string | null; linkCode: string | null; since: string | null; error: string | null; encryptedTold?: string[] }
type Loaded = { secret: Secret; info: Info };

/** Characters per message: 12,000 characters stay under the 65,536-byte event limit even in 4-byte UTF-8. */
const MAX_TEXT = 12_000;
const MAX_DOWNLOAD = 20 * 1024 * 1024;
const MAX_UPLOAD = 20 * 1024 * 1024;
const syncTimeout = () => Math.max(0, Number(process.env.MATRIX_SYNC_TIMEOUT_MS ?? 30_000));
/** Only what the bot reads: room messages, encrypted events (to explain), memberships (to recount a room); nothing else. */
const FILTER = JSON.stringify({
  presence: { not_types: ["*"] }, account_data: { not_types: ["*"] },
  room: { timeline: { types: ["m.room.message", "m.room.encrypted", "m.room.member"], limit: 50 }, state: { not_types: ["*"] }, ephemeral: { not_types: ["*"] }, account_data: { not_types: ["*"] } },
});

/** A refusal from Matrix or from the form, said in the owner's language (channeltext.ts, lang/*.ts). */
export class MatrixError extends Error {
  constructor(message: string, readonly vars: Record<string, string> = {}, readonly status = 0, readonly errcode = "") { super(message); }
  said(locale: Locale | undefined) { return chText(locale, this.message, this.vars); }
}

const base = (homeserver: string) => (process.env.MATRIX_API_URL ?? homeserver).replace(/\/$/, "");
const auth = (token: string) => ({ authorization: `Bearer ${token}` });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function retryAfter(res: Response, data: any): Promise<number> {
  const header = Number(res.headers.get("retry-after"));
  const ms = Number.isFinite(header) && header > 0 ? header * 1000 : Number(data?.retry_after_ms ?? 1000);
  return Math.min(30_000, Math.max(100, ms));
}

async function rest<T = any>(homeserver: string, token: string, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await guardedFetch(`${base(homeserver)}${path}`, {
      method, headers: { ...auth(token), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: signal ?? AbortSignal.timeout(30_000),
    });
    const data = (await firstJson(res, ANSWER_BYTES).catch(() => ({}))) as any;
    if (res.status === 429 && attempt === 0) { await wait(await retryAfter(res, data)); continue; }
    if (!res.ok) throw new MatrixError(data?.errcode ? `${data.errcode} (${res.status})` : `Matrix answered ${res.status}`, {}, res.status, String(data?.errcode ?? ""));
    return data as T;
  }
}
const call = <T = any>(s: Loaded, method: string, path: string, body?: unknown, signal?: AbortSignal) => rest<T>(s.info.homeserver, s.secret.token, method, path, body, signal);
const enc = encodeURIComponent;

const load = (botId: string) => channelStore.get<Secret, Info>(botId, "matrix");
const patch = (botId: string, change: (i: Info) => Info) => channelStore.patch<Info>(botId, "matrix", change);

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Event ids the bot sent (so a reply to one of them in a group calls the bot), in memory. */
const sentByBot = new Set<string>();
const remember = (id: string | undefined) => { if (!id) return; sentByBot.add(id); if (sentByBot.size > 5000) sentByBot.delete(sentByBot.values().next().value!); };
let txnCounter = 0;
const txnId = () => `sk${Date.now().toString(36)}${(++txnCounter).toString(36)}`;

async function sendEvent(s: Loaded, room: string, content: Record<string, unknown>): Promise<string | null> {
  const r = await call<{ event_id?: string }>(s, "PUT", `/_matrix/client/v3/rooms/${enc(room)}/send/m.room.message/${txnId()}`, content);
  remember(r.event_id);
  return r.event_id ?? null;
}

interface PostOptions { notice?: boolean; replyTo?: string; botId?: string }
/**
 * Sends a reply as plain text (Matrix clients show the Markdown as written), split under MAX_TEXT characters. With
 * `botId`, the parts that could not go out are kept with « Renvoyer » (channelresend.ts).
 */
async function post(s: Loaded, room: string, text: string, o: PostOptions = {}): Promise<string | null> {
  let last: string | null = null;
  const parts = splitMessage(text, MAX_TEXT);
  for (const [i, part] of parts.entries()) {
    const content = {
      msgtype: o.notice ? "m.notice" : "m.text", body: part, "m.mentions": {},
      ...(o.replyTo && i === 0 ? { "m.relates_to": { "m.in_reply_to": { event_id: o.replyTo } } } : {}),
    };
    const id = await sendEvent(s, room, content).catch((err) => { console.error("[matrix send]", (err as Error).message); return undefined; });
    if (id === undefined) { const bot = o.botId ? bots.byId(o.botId) : null; if (bot) failedSend(bot, "matrix", { chat: room }, parts.slice(i).join("\n\n")); return last; }
    last = id ?? last;
  }
  return last;
}

async function upload(s: Loaded, room: string, a: Pick<Attachment, "name" | "mime">, bytes: Buffer): Promise<boolean> {
  if (bytes.length > MAX_UPLOAD || !bytes.length) return false;
  const mime = a.mime || "application/octet-stream";
  const res = await guardedFetch(`${base(s.info.homeserver)}/_matrix/media/v3/upload?filename=${enc(a.name)}`, {
    method: "POST", headers: { ...auth(s.secret.token), "content-type": mime }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(120_000),
  });
  if (res.status === 413) return false;
  const data = (await firstJson(res).catch(() => ({}))) as { content_uri?: string; errcode?: string };
  if (!res.ok || !data.content_uri) throw new MatrixError(`${data.errcode ?? "upload"} (${res.status})`);
  const msgtype = mime.startsWith("image/") ? "m.image" : mime.startsWith("audio/") ? "m.audio" : mime.startsWith("video/") ? "m.video" : "m.file";
  await sendEvent(s, room, { msgtype, body: a.name, filename: a.name, url: data.content_uri, info: { mimetype: mime, size: bytes.length }, "m.mentions": {} });
  return true;
}

function sinkTo(botId: string, room: string): Sink | null {
  if (!load(botId)) return null;
  return {
    text: async (t) => { const s = load(botId); if (s) await post(s, room, t, { botId }); },
    file: async (a, bytes) => { const s = load(botId); return s ? upload(s, room, a, bytes) : false; },
  };
}

/** "typing…" in the room while the bot works (each call lasts 15 s), at most 10 minutes; stopped when it is done. */
function keepTyping(botId: string, room: string) {
  const started = Date.now();
  const tick = () => {
    const s = load(botId);
    if (!s) return;
    const path = `/_matrix/client/v3/rooms/${enc(room)}/typing/${enc(s.info.botUserId)}`;
    if (Date.now() - started > 10 * 60_000 || (Date.now() - started > 8000 && !getLive(botId).running)) { void call(s, "PUT", path, { typing: false }).catch(() => {}); return; }
    void call(s, "PUT", path, { typing: true, timeout: 15_000 }).catch(() => {});
    setTimeout(tick, 8000).unref();
  };
  tick();
}

// ── Rooms ────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Members { at: number; count: number; names: Map<string, string> }
const members = new Map<string, Members>();
const roomNames = new Map<string, string>();
/** Who is in a room (cached 10 minutes, forgotten when a membership changes): 2 people or fewer is a direct room. */
async function roomMembers(botId: string, s: Loaded, room: string): Promise<Members> {
  const key = `${botId}:${room}`;
  const hit = members.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit;
  const r = await call<{ joined?: Record<string, { display_name?: string | null }> }>(s, "GET", `/_matrix/client/v3/rooms/${enc(room)}/joined_members`).catch(() => null);
  const joined = r?.joined ?? {};
  const m: Members = { at: Date.now(), count: Object.keys(joined).length || 2, names: new Map(Object.entries(joined).map(([id, v]) => [id, String(v?.display_name ?? "")])) };
  members.set(key, m);
  if (members.size > 2000) members.delete(members.keys().next().value!);
  return m;
}
async function roomName(s: Loaded, room: string): Promise<string> {
  const hit = roomNames.get(room);
  if (hit !== undefined) return hit;
  const r = await call<{ name?: string }>(s, "GET", `/_matrix/client/v3/rooms/${enc(room)}/state/m.room.name/`).catch(() => null);
  const name = String(r?.name ?? "").trim();
  roomNames.set(room, name);
  if (roomNames.size > 2000) roomNames.delete(roomNames.keys().next().value!);
  return name;
}

async function join(botId: string, s: Loaded, room: string, why: string) {
  await call(s, "POST", `/_matrix/client/v3/join/${enc(room)}`, {});
  const bot = bots.byId(botId);
  if (bot) audit(bot.userId, "channel", `${bot.name}: Matrix room joined (${why})`, bot.id);
}

interface StrippedEvent { type?: string; state_key?: string; sender?: string; content?: Record<string, any> }
const invitesSeen = new Set<string>();
/** An invitation: joined when it is a direct chat, from the owner, before linking, or for a group the owner turned on. */
async function handleInvite(botId: string, room: string, events: StrippedEvent[]) {
  const s = load(botId);
  const bot = bots.byId(botId);
  if (!s || !bot || invitesSeen.has(`${botId}:${room}`)) return;
  invitesSeen.add(`${botId}:${room}`);
  if (invitesSeen.size > 5000) invitesSeen.delete(invitesSeen.values().next().value!);
  const mine = events.find((e) => e.type === "m.room.member" && e.state_key === s.info.botUserId);
  const inviter = String(mine?.sender ?? "");
  const direct = mine?.content?.is_direct === true;
  const group = groups.list(botId).find((g) => g.channel === "matrix" && g.chatId === room);
  if (direct || !s.info.ownerId || inviter === s.info.ownerId || group?.status === "allowed") {
    // A failed join is tried again at the next invitation seen (the set forgets it).
    await join(botId, s, room, direct ? "direct chat" : inviter === s.info.ownerId ? "invited by the owner" : group ? "group turned on" : "before linking").catch((err) => { invitesSeen.delete(`${botId}:${room}`); throw err; });
    return;
  }
  if (group) return;
  // Someone else asks the bot into a room: it waits for the owner in Sklubot (channelgroups.ts); turning it on joins.
  const name = String(events.find((e) => e.type === "m.room.name")?.content?.name ?? "");
  await groupSaid(bot, "matrix", { chatId: room, chatName: name, sender: { id: inviter, name: inviter }, isOwner: false, text: "", addressed: true, hasFile: false }, async () => {});
}

// ── Receiving ────────────────────────────────────────────────────────────────────────────────────────────────────
interface RoomEvent { type?: string; event_id?: string; sender?: string; state_key?: string; content?: Record<string, any> }

const COMMANDS: Record<string, "tasks" | "status" | "stop" | "usage" | "memory" | "help"> = {
  taches: "tasks", "tâches": "tasks", tasks: "tasks", etat: "status", "état": "status", status: "status", stop: "stop", usage: "usage",
  memoire: "memory", "mémoire": "memory", memory: "memory", aide: "help", help: "help",
};
/** The words that answer an approval question (Matrix has no buttons): yes / no in the languages Sklubot speaks. */
const YES = new Set(["oui", "o", "yes", "y", "si", "sí", "ja", "sim", "是", "好"]);
const NO = new Set(["non", "n", "no", "nein", "não", "nao", "否", "不"]);
const answerWord = (text: string): boolean | null => {
  const w = text.trim().toLowerCase().replace(/(?<![.!。！\s])[.!。！\s]+$/u, "");
  return YES.has(w) ? true : NO.has(w) ? false : null;
};

/** Approval questions posted to the owner and still open, with the event that asked each one (memory only). */
const asked = new Map<string, { approvalId: string; eventId: string | null }[]>();
const FILE_TYPES = new Set(["m.file", "m.image", "m.audio", "m.video"]);

/** A reply quotes the message it answers in lines starting with "> " (the fallback): they are not the owner's words. */
function plainBody(c: Record<string, any>): string {
  let text = String(c.body ?? "");
  if (c["m.relates_to"]?.["m.in_reply_to"]) text = text.replace(/^(> [^\n]*\n?)+\n?/, "");
  return text.trim();
}

async function download(s: Loaded, c: Record<string, any>): Promise<Buffer> {
  if (Number(c.info?.size ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  const m = /^mxc:\/\/([^/]+)\/([^/?#]+)$/.exec(String(c.url ?? ""));
  if (!m) throw new MatrixError("no file address");
  const res = await guardedFetch(`${base(s.info.homeserver)}/_matrix/client/v1/media/download/${enc(m[1])}/${enc(m[2])}`, { headers: auth(s.secret.token), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new MatrixError(`file ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD) throw new RangeError("too large");
  const bytes = await firstBytes(res, MAX_DOWNLOAD + 1);
  if (bytes.length > MAX_DOWNLOAD) throw new RangeError("too large");
  return bytes;
}

/** The last message that called the bot in a group (its reply answers it). */
const lastCall = new Map<string, string>();

async function handleGroupMessage(bot: BotRecord, s: Loaded, room: string, ev: RoomEvent, who: string) {
  const c = ev.content ?? {};
  const self = s.info.botUserId;
  const body = plainBody(c);
  const mentioned = (Array.isArray(c["m.mentions"]?.user_ids) && c["m.mentions"].user_ids.includes(self)) || body.includes(self) || sentByBot.has(String(c["m.relates_to"]?.["m.in_reply_to"]?.event_id ?? ""));
  const text = body.replaceAll(self, "").trim();
  const said = await groupSaid(bot, "matrix", {
    chatId: room, chatName: await roomName(s, room), sender: { id: ev.sender!, name: who },
    isOwner: !!s.info.ownerId && ev.sender === s.info.ownerId, text, addressed: mentioned, hasFile: FILE_TYPES.has(String(c.msgtype)),
  }, (t) => post(s, room, t, { replyTo: ev.event_id }));
  if (said === "taken") { if (ev.event_id) lastCall.set(`${bot.id}:${room}`, ev.event_id); keepTyping(bot.id, room); }
}

/** The owner answered « oui » / « non »: the question they replied to, else the latest one still open. */
function answerAsked(bot: BotRecord, allow: boolean, replyTo: string): string | null {
  const open = (asked.get(bot.id) ?? []).filter((q) => approvals.byId(q.approvalId)?.status === "pending");
  asked.set(bot.id, open);
  const q = open.find((x) => x.eventId && x.eventId === replyTo) ?? open.at(-1);
  if (!q) return null;
  asked.set(bot.id, open.filter((x) => x !== q));
  return answerApproval(bot, q.approvalId, allow, "Matrix", privateApproval);
}

export async function handleEvent(botId: string, room: string, ev: RoomEvent) {
  const bot = bots.byId(botId);
  const s = load(botId);
  if (!bot || !s || !ev.sender || ev.sender === s.info.botUserId) return;
  const loc = users.localeOf(bot.userId);
  if (ev.type === "m.room.member") { members.delete(`${botId}:${room}`); return; }
  if (ev.type === "m.room.encrypted") {
    // No end-to-end encryption here: say once per room how to talk to the bot instead.
    if ((s.info.encryptedTold ?? []).includes(room)) return;
    patch(botId, (i) => ({ ...i, encryptedTold: [...(i.encryptedTold ?? []), room].slice(-500) }));
    await post(s, room, chText(loc, "🔒 This room is end-to-end encrypted: {bot} cannot read it. Create a room with encryption turned off, invite {bot} there and write to it in that room.", { bot: bot.name }), { notice: true });
    return;
  }
  const c = ev.content ?? {};
  // m.notice is never answered automatically (no loops between bots); an edit is not a new message.
  if (ev.type !== "m.room.message" || c.msgtype === "m.notice" || c["m.relates_to"]?.rel_type === "m.replace") return;
  const people = await roomMembers(botId, s, room);
  const who = people.names.get(ev.sender) || ev.sender;
  if (people.count > 2) { await handleGroupMessage(bot, s, room, ev, who); return; }
  const hasFile = FILE_TYPES.has(String(c.msgtype));
  const text = hasFile ? "" : plainBody(c);
  const reply = (t: string) => post(s, room, t, { notice: true });
  if (!s.info.ownerId) {
    const code = text.replace(/^[!/]?start\s+/i, "").trim().toUpperCase();
    if (s.info.linkCode && code === s.info.linkCode) {
      patch(botId, (i) => ({ ...i, ownerId: ev.sender!, ownerDm: room, linkCode: null }));
      audit(bot.userId, "channel", `${bot.name}: Matrix linked`, bot.id);
      await post(s, room, chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    } else await reply(chText(loc, "🔒 To link this bot, send the code shown in Sklubot."));
    return;
  }
  if (ev.sender !== s.info.ownerId) {
    await strangerMessage(bot, "matrix", { id: ev.sender, name: who, replyTo: room }, text, hasFile, reply);
    return;
  }
  const say = (t: string) => post(s, room, t);
  const yes = answerWord(text);
  if (yes !== null) {
    const said = answerAsked(bot, yes, String(c["m.relates_to"]?.["m.in_reply_to"]?.event_id ?? ""));
    if (said) { await say(said); return; }
  }
  const cmd = /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) { if (COMMANDS[cmd] === "stop") stopAllWork(bot.id); await say(commandAnswer(bot, COMMANDS[cmd])); audit(bot.userId, "channel", `${bot.name}: Matrix !${cmd}`, bot.id); return; }
  const attachments: Attachment[] = [];
  if (hasFile) {
    try {
      const bytes = await download(s, c);
      const name = String(c.filename ?? c.body ?? "file").replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
      attachments.push({ ...storeBytes(bot.id, "uploads", name, bytes), mime: String(c.info?.mimetype ?? "") || "application/octet-stream" });
      audit(bot.userId, "channel", `${bot.name}: Matrix file received (${name})`, bot.id);
    } catch (err) {
      await say(chText(loc, err instanceof RangeError ? "This file is over 20 MB: send it from the app instead." : "I could not get this file. Try again, or send it from the app."));
      return;
    }
  }
  const sink = sinkTo(botId, room);
  if (!sink) return;
  if (s.info.ownerDm !== room) patch(botId, (i) => ({ ...i, ownerDm: room }));
  const out = ownerMessage(bot, "matrix", text, attachments, sink);
  if (out.paused) await say(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
  else keepTyping(bot.id, room);
}

// ── The sync loop ────────────────────────────────────────────────────────────────────────────────────────────────
interface SyncAnswer {
  next_batch?: string;
  rooms?: { join?: Record<string, { timeline?: { events?: RoomEvent[] } }>; invite?: Record<string, { invite_state?: { events?: StrippedEvent[] } }> };
}
interface Poll { stopped: boolean; ctrl: AbortController | null; online: boolean; tries: number }
const polls = new Map<string, Poll>();

/** One sync answer. The first one (no `since`) only gives the starting point: old messages are not answered. */
async function handleSync(botId: string, data: SyncAnswer, first: boolean) {
  for (const [room, inv] of Object.entries(data.rooms?.invite ?? {})) await handleInvite(botId, room, inv.invite_state?.events ?? []).catch((err) => console.error("[matrix invite]", (err as Error).message));
  if (first) return;
  for (const [room, r] of Object.entries(data.rooms?.join ?? {})) {
    for (const ev of r.timeline?.events ?? []) await handleEvent(botId, room, ev).catch((err) => console.error("[matrix message]", (err as Error).message));
  }
}

async function loop(botId: string, p: Poll) {
  while (!p.stopped) {
    const s = load(botId);
    if (!s || !bots.byId(botId)) { stopPoll(botId); return; }
    const first = !s.info.since;
    try {
      const q = new URLSearchParams({ filter: FILTER, timeout: String(first ? 0 : syncTimeout()) });
      if (s.info.since) q.set("since", s.info.since);
      p.ctrl = new AbortController();
      const data = await call<SyncAnswer>(s, "GET", `/_matrix/client/v3/sync?${q}`, undefined, AbortSignal.any([p.ctrl.signal, AbortSignal.timeout(syncTimeout() + 30_000)]));
      if (p.stopped) return;
      p.online = true;
      p.tries = 0;
      if (s.info.error) patch(botId, (i) => ({ ...i, error: null }));
      await handleSync(botId, data, first);
      if (data.next_batch && data.next_batch !== s.info.since) patch(botId, (i) => ({ ...i, since: data.next_batch! }));
    } catch (err) {
      if (p.stopped) return;
      p.online = false;
      const e = err as MatrixError;
      patch(botId, (i) => ({ ...i, error: e.message }));
      // A token the homeserver no longer knows (logged out, revoked): retrying will not help.
      if (e.status === 401 || e.errcode === "M_UNKNOWN_TOKEN") { stopPoll(botId); return; }
      p.tries = Math.min(p.tries + 1, 6);
      await wait(Math.min(60_000, Number(process.env.CHANNEL_RETRY_MS ?? 1000) * 2 ** p.tries));
    }
  }
}

function startPoll(botId: string) {
  stopPoll(botId);
  const p: Poll = { stopped: false, ctrl: null, online: false, tries: 0 };
  polls.set(botId, p);
  void loop(botId, p);
}
function stopPoll(botId: string) {
  const p = polls.get(botId);
  if (!p) return;
  p.stopped = true;
  p.online = false;
  p.ctrl?.abort();
  polls.delete(botId);
}

/** The homeserver's client address: the one typed, or the one its /.well-known/matrix/client names. */
async function discover(raw: string): Promise<string> {
  const typed = raw.trim().replace(/(?<!\/)\/+$/, "");
  if (!typed) throw new MatrixError("Enter the homeserver address (for example https://matrix.org).");
  let url: URL;
  try { url = new URL(/^[a-z][\w+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`); } catch { throw new MatrixError("Enter the homeserver address (for example https://matrix.org)."); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (process.env.MATRIX_API_URL || process.env.ALLOW_PRIVATE_FETCH === "1"))) throw new MatrixError("Enter the homeserver address (for example https://matrix.org).");
  const origin = url.origin;
  if (process.env.MATRIX_API_URL) return origin;
  try { await assertPublicUrl(origin); } catch (err) {
    if (err instanceof BlockedAddressError) throw new MatrixError("The homeserver address points to a private or local network: refused.");
    throw new MatrixError("Could not reach the homeserver ({why}).", { why: url.hostname });
  }
  const known = await guardedFetch(`${origin}/.well-known/matrix/client`, { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? firstJson(r) : null)).catch(() => null) as { "m.homeserver"?: { base_url?: string } } | null;
  const found = known?.["m.homeserver"]?.base_url;
  if (found) { try { const u = new URL(found); if (u.protocol === "https:") { await assertPublicUrl(u.origin); return `${u.origin}${u.pathname}`.replace(/(?<!\/)\/+$/, ""); } } catch { /* the address typed */ } }
  return origin;
}

export const matrix = {
  status(bot: BotRecord): MatrixChannelStatus {
    const i = channelStore.info<Info>(bot.id, "matrix");
    return { connected: !!i, homeserver: i?.homeserver ?? null, botUser: i?.botUserId ?? null, linked: !!i?.ownerId, linkCode: i && !i.ownerId ? i.linkCode : null, online: !!polls.get(bot.id)?.online, error: i?.error ?? null };
  },
  /** Checks the token (GET …/account/whoami), seals it, starts the sync. The token never goes to a log or an answer. */
  async connect(bot: BotRecord, raw: { homeserver?: unknown; token?: unknown }): Promise<MatrixChannelStatus> {
    const token = String(raw.token ?? "").trim();
    if (!/^[\x21-\x7e]{16,1024}$/.test(token)) throw new MatrixError("That does not look like a Matrix access token (Element → Settings → Help & About → Advanced → Access token).");
    const homeserver = await discover(String(raw.homeserver ?? ""));
    const me = await rest<{ user_id?: string }>(homeserver, token, "GET", "/_matrix/client/v3/account/whoami").catch((err) => {
      if (err instanceof MatrixError && err.status) throw new MatrixError("The homeserver refused this access token ({why}).", { why: err.message });
      throw new MatrixError("Could not reach the homeserver ({why}).", { why: new URL(homeserver).hostname });
    });
    if (!me.user_id || !me.user_id.startsWith("@")) throw new MatrixError("The homeserver refused this access token ({why}).", { why: "whoami" });
    channelStore.set(bot.id, "matrix", { token } satisfies Secret, { homeserver, botUserId: me.user_id, ownerId: null, ownerDm: null, linkCode: newLinkCode(), since: null, error: null } satisfies Info);
    audit(bot.userId, "channel", `${bot.name}: Matrix account ${me.user_id} connected`, bot.id);
    startPoll(bot.id);
    return matrix.status(bot);
  },
  disconnect(bot: BotRecord) {
    stopPoll(bot.id);
    channelStore.remove(bot.id, "matrix");
    asked.delete(bot.id);
    audit(bot.userId, "channel", `${bot.name}: Matrix disconnected`, bot.id);
  },
  start() {
    for (const id of channelStore.botsWith("matrix")) if (bots.byId(id)) startPoll(id);
    onTurnEvent((e) => {
      const s = load(e.bot.id);
      if (!s?.info.ownerId || !s.info.ownerDm) return;
      if (e.type === "reply" && ownerWindowOf(e.bot.id) === "matrix") return;
      if (e.type === "reply" && !phonesWanted(e.runId)) return; // a routine's result goes where its owner chose (routinedelivery.ts)
      const loc = users.localeOf(e.bot.userId);
      void (async () => {
        if (e.type === "waiting") {
          const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
          const hint = !e.approvalId ? "" : answerable ? chText(loc, "Answer “yes” or “no” (as a reply to this message if several questions wait).") : chText(loc, "🔒 Answer in the app.");
          const eventId = await post(s, s.info.ownerDm!, `⏳ ${e.text}${hint ? `\n${hint}` : ""}`, { botId: e.bot.id });
          if (answerable) asked.set(e.bot.id, [...(asked.get(e.bot.id) ?? []), { approvalId: e.approvalId!, eventId }].slice(-20));
          return;
        }
        await post(s, s.info.ownerDm!, e.text, { botId: e.bot.id });
      })().catch((err) => console.error("[matrix notify]", (err as Error).message));
    });
  },
  stopAll() { for (const id of [...polls.keys()]) stopPoll(id); },
  /** The owner's direct room with the bot, for a routine's result (routinedelivery.ts); false when not linked. */
  async toOwner(bot: BotRecord, text: string): Promise<boolean> {
    const s = load(bot.id);
    if (!s?.info.ownerId || !s.info.ownerDm) return false;
    return (await post(s, s.info.ownerDm, text, { botId: bot.id })) !== null;
  },
};

// A group's replies go back to its room, as an answer to the message that called the bot; turning a group on joins it.
registerGroupSink("matrix", (bot, g) => (load(bot.id) ? { text: async (t) => { const s = load(bot.id); if (s) await post(s, g.chatId, t, { replyTo: lastCall.get(`${bot.id}:${g.chatId}`), botId: bot.id }); } } : null));
onGroupsChanged("matrix", (botId) => {
  const s = load(botId);
  if (!s) return;
  for (const g of groups.list(botId)) if (g.channel === "matrix" && g.status === "allowed") void join(botId, s, g.chatId, "group turned on").catch(() => {});
});
// « Renvoyer » sends the kept text again to the same room; throws while Matrix refuses.
registerResender("matrix", async (bot, target, text) => {
  const s = load(bot.id);
  if (!s) throw new MatrixError("Matrix is not connected");
  for (const part of splitMessage(text, MAX_TEXT)) await sendEvent(s, target.chat, { msgtype: "m.text", body: part, "m.mentions": {} });
});
// An approved person's replies go to their direct room with the bot; they hear when the owner approves them.
registerContactSink("matrix", (bot, c: ContactRecord) => (c.replyTo ? sinkTo(bot.id, c.replyTo) : null));
onApproved("matrix", (bot, c) => { if (c.replyTo) void sinkTo(bot.id, c.replyTo)?.text(chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name })); });
