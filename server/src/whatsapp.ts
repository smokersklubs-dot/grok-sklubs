/**
 * WhatsApp as a channel to talk to a bot — self-hosted, like Signal (signal.ts) but without a side service:
 * Sklubot itself holds the linked-device session (Baileys, the open-source WhatsApp Web protocol library)
 * and the owner pairs it by scanning a QR in WhatsApp → Linked devices, from this bot's screen.
 *
 * Honest limits, said in the settings too: WhatsApp's terms reserve automation to its official Business
 * API; a linked device like this one can be rate-limited or banned by WhatsApp, so the bot should run on
 * a number dedicated to it, never the owner's personal number. What Sklubot adds on top is the same
 * discipline as every channel: the owner links their own WhatsApp with the code from the screen, anyone
 * else gets an access code (channelaccess.ts) and, once approved, talks as a member (channelrelay.ts);
 * approval questions are answered "oui"/"non" (never a payment, a vault value or the owner's computer:
 * telegram.ts privateApproval, channelrelay.ts answerApproval); files the owner sends reach the bot's
 * library and files the bot attaches go back; long replies are split; "typing…" while the bot works.
 * A WhatsApp group is a group (channelgroups.ts): the bot answers there only once the owner turned it
 * on in Sklubot, when mentioned or when every-message is set.
 *
 * Storage: the Baileys credentials and Signal keys live in the bot's sealed channel row (channelstore.ts,
 * kind "whatsapp"), serialized with Baileys' own BufferJSON so Buffers survive — the same sealed-at-rest
 * treatment as the other channels' tokens. The QR string only transits in the plain info while pairing.
 *
 * Baileys v7 API as documented in its bundled types (lib/Types, lib/Utils):
 *  - makeWASocket({ auth: { creds, keys }, logger, printQRInTerminal: false, ... }) with
 *    makeCacheableSignalKeyStore(keys) over our store; initAuthCreds() for a fresh session.
 *  - ev "connection.update" { qr, connection, lastDisconnect } (DisconnectReason.loggedOut = 401),
 *    ev "creds.update" → persist, ev "messages.upsert" { messages, type } ("notify" only is answered).
 *  - sendMessage(jid, { text } | { image|document|audio, ... }), sendPresenceUpdate("composing", jid),
 *    downloadMediaMessage(msg, "buffer", {}) on the socket, groupMetadata(jid) for a group's subject.
 *  - JIDs: "336…@s.whatsapp.net" (phone), "…@lid" (hidden-number id, with remoteJidAlt/participantAlt
 *    giving the phone JID when WhatsApp reveals it), "…@g.us" groups; our own id may carry ":device".
 */
import { getLive } from "./bus.js";
import { onTurnEvent } from "./agent/loop.js";
import { newLinkCode, onApproved, type ContactRecord } from "./channelaccess.js";
import { answerApproval, groupSaid, ownerMessage, ownerWindowOf, registerContactSink, splitMessage, strangerMessage, type Sink } from "./channelrelay.js";
import { registerGroupSink } from "./channelgroups.js";
import { channelStore } from "./channelstore.js";
import { chText } from "./channeltext.js";
import type { WhatsappChannelStatus } from "./channeltypes.js";
import { storeBytes } from "./computer.js";
import { qrSvg } from "./qrcodegen.js";
import { commandAnswer, onlyInApp, privateApproval } from "./telegram.js";
import { approvals, audit, bots, users, type BotRecord } from "./store.js";
import type { Attachment, Locale } from "./shared.js";
import { stopAllWork } from "./channelstatus.js";
import { failedSend, registerResender } from "./channelresend.js";
import { phonesWanted } from "./routinedelivery.js";
import makeWASocket, {
  BufferJSON, DisconnectReason, downloadMediaMessage as baileysDownload, fetchLatestBaileysVersion, initAuthCreds, makeCacheableSignalKeyStore,
  type AuthenticationCreds, type AuthenticationState,
} from "@whiskeysockets/baileys";

/** What is not secret (the owner's JID, the link code, pairing QR, last error). Credentials/keys are the sealed secret. */
interface Info {
  ownerJid: string | null;
  ownerName: string | null;
  linkCode: string | null;
  /** The bot's own number (digits), once the device is linked. */
  number: string | null;
  qr: string | null;
  error: string | null;
}
type Secret = { auth: string };
type Loaded = { secret: Secret; info: Info };

const MAX_TEXT = 4000;
const MAX_DOWNLOAD = 16 * 1024 * 1024;
const MAX_UPLOAD = 16 * 1024 * 1024;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class WhatsAppError extends Error {
  constructor(message: string, readonly vars: Record<string, string | number> = {}) { super(message); }
  said(locale: Locale | undefined) { return chText(locale, this.message, this.vars); }
}

const silentLogger: any = {
  level: "silent",
  trace() {}, debug() {}, info() {}, warn() {},
  error(...a: unknown[]) { console.error("[whatsapp]", ...a.map((x) => (x instanceof Error ? x.message : String(x)).slice(0, 300))); },
  child() { return silentLogger; },
};

const load = (botId: string) => channelStore.get<Secret, Info>(botId, "whatsapp");
const infoOf = (botId: string): Info | null => channelStore.info<Info>(botId, "whatsapp");
function patchInfo(botId: string, change: Partial<Info>) {
  channelStore.patch<Info>(botId, "whatsapp", (cur) => ({ ...(cur as Info), ...change }));
}

/** "336123:4@s.whatsapp.net" → "336123@s.whatsapp.net"; the phone digits of a JID, or null. */
const normJid = (jid: unknown): string | null => (typeof jid === "string" && jid ? jid.replace(/:\d+@/, "@") : null);
const phoneOf = (jid: unknown): string | null => {
  const j = normJid(jid);
  if (!j) return null;
  const user = j.split("@")[0];
  return /^\d{5,15}$/.test(user) ? user : null;
};

// ── Auth state over the sealed channel row ─────────────────────────────────────────────────────────────────────

type KeyData = Record<string, Record<string, unknown>>;

interface Session {
  botId: string;
  sock: any;
  creds: AuthenticationCreds;
  keyData: KeyData;
  stopped: boolean;
  online: boolean;
  tries: number;
  chain: Promise<void>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
}
const sessions = new Map<string, Session>();

function persistNow(s: Session) {
  if (s.persistTimer) { clearTimeout(s.persistTimer); s.persistTimer = null; }
  const info = infoOf(s.botId);
  if (!info) return; // disconnected while a save was pending
  try {
    channelStore.set(s.botId, "whatsapp", { auth: JSON.stringify({ creds: s.creds, keys: s.keyData }, BufferJSON.replacer) } satisfies Secret, info);
  } catch (err) { console.error("[whatsapp auth save]", (err as Error).message); }
}
function schedulePersist(s: Session) {
  if (s.persistTimer) return;
  s.persistTimer = setTimeout(() => persistNow(s), 250);
  s.persistTimer.unref?.();
}

function authStateOf(s: { creds: AuthenticationCreds; keyData: KeyData }): AuthenticationState {
  const rawKeys = {
    get: async (type: string, ids: string[]) => {
      const out: Record<string, unknown> = {};
      for (const id of ids) { const v = s.keyData[type]?.[id]; if (v !== undefined) out[id] = v; }
      return out;
    },
    set: async (data: Record<string, Record<string, unknown | null>>) => {
      for (const [type, entries] of Object.entries(data)) {
        s.keyData[type] ??= {};
        for (const [id, value] of Object.entries(entries)) {
          if (value === null || value === undefined) delete s.keyData[type][id];
          else s.keyData[type][id] = value;
        }
      }
      schedulePersist(s as Session);
    },
  };
  return { creds: s.creds, keys: makeCacheableSignalKeyStore(rawKeys as any, silentLogger) };
}

/** The socket factory — a seam so tests can drive a fake socket instead of WhatsApp's servers. */
type SocketFactory = (state: AuthenticationState) => Promise<any>;
let socketFactory: SocketFactory = async (state) => {
  const version = await fetchLatestBaileysVersion().then((r) => r.version).catch(() => undefined);
  return makeWASocket({
    version: version as any,
    auth: state,
    logger: silentLogger,
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });
};
export function _setWhatsappSocketFactoryForTest(fn: SocketFactory | null) {
  socketFactory = fn ?? (async (state) => {
    const version = await fetchLatestBaileysVersion().then((r) => r.version).catch(() => undefined);
    return makeWASocket({ version: version as any, auth: state, logger: silentLogger, printQRInTerminal: false, syncFullHistory: false, markOnlineOnConnect: false });
  });
}
export const _whatsappSessionForTest = (botId: string) => sessions.get(botId) ?? null;

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────────────────

const sentIds = new Set<string>();
const rememberSent = (id: unknown) => {
  if (typeof id !== "string" || !id) return;
  sentIds.add(id);
  if (sentIds.size > 2000) sentIds.delete(sentIds.values().next().value!);
};

async function sessionOf(botId: string): Promise<Session | null> {
  const s = sessions.get(botId);
  return s && !s.stopped ? s : null;
}

async function post(botId: string, to: string, text: string, o: { botId?: string } = {}): Promise<string | null> {
  const s = await sessionOf(botId);
  if (!s) return null;
  let lastId: string | null = null;
  const parts = splitMessage(text, MAX_TEXT);
  for (const [i, part] of parts.entries()) {
    try {
      const sent = await s.sock.sendMessage(to, { text: part });
      const id = sent?.key?.id;
      rememberSent(id);
      if (typeof id === "string") lastId = id;
    } catch (err) {
      console.error("[whatsapp send]", (err as Error).message);
      const bot = o.botId ? bots.byId(o.botId) : null;
      if (bot) failedSend(bot, "whatsapp", { chat: to }, parts.slice(i).join("\n\n"));
      return lastId;
    }
  }
  return lastId;
}

async function uploadTo(s: Session, to: string, a: Pick<Attachment, "name" | "mime">, bytes: Buffer): Promise<boolean> {
  if (!bytes.length || bytes.length > MAX_UPLOAD) return false;
  const mime = (a.mime || "application/octet-stream").replace(/[;\s]/g, "");
  const name = a.name.replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
  if (/^image\//.test(mime)) await s.sock.sendMessage(to, { image: bytes, fileName: name, mimetype: mime });
  else if (/^audio\//.test(mime)) await s.sock.sendMessage(to, { audio: bytes, fileName: name, mimetype: mime, ptt: false });
  else await s.sock.sendMessage(to, { document: bytes, fileName: name, mimetype: mime });
  return true;
}

function sinkTo(botId: string, to: string): Sink | null {
  if (!load(botId)) return null;
  return {
    text: async (t) => { await post(botId, to, t, { botId }); },
    file: async (a, bytes) => { const s = await sessionOf(botId); return s ? uploadTo(s, to, a, bytes).catch(() => false) : false; },
  };
}

/** "typing…" in the conversation while the bot works (renewed every 8 s), at most 10 minutes. */
function keepTyping(botId: string, to: string) {
  const started = Date.now();
  const tick = () => {
    const s = sessions.get(botId);
    if (!s || s.stopped) return;
    if (Date.now() - started > 10 * 60_000 || (Date.now() - started > 8000 && !getLive(botId).running)) {
      void s.sock.sendPresenceUpdate?.("paused", to).catch(() => {});
      return;
    }
    void s.sock.sendPresenceUpdate?.("composing", to).catch(() => {});
    setTimeout(tick, 8000).unref();
  };
  tick();
}

// ── Receiving ────────────────────────────────────────────────────────────────────────────────────────────────────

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

/** Approval questions posted to the owner and still open, with the id of the message that asked each one. */
const asked = new Map<string, { approvalId: string; msgId: string | null }[]>();

function answerAsked(bot: BotRecord, allow: boolean, quotedId: string | null): string | null {
  const open = (asked.get(bot.id) ?? []).filter((x) => approvals.byId(x.approvalId)?.status === "pending");
  asked.set(bot.id, open);
  const q = open.find((x) => x.msgId && quotedId && x.msgId === quotedId) ?? open.at(-1);
  if (!q) return null;
  asked.set(bot.id, open.filter((x) => x !== q));
  return answerApproval(bot, q.approvalId, allow, "WhatsApp", privateApproval);
}

/** Unwraps ephemeral / view-once / document-with-caption wrappers to the real message. */
function unwrap(m: any): any {
  if (!m || typeof m !== "object") return {};
  return m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message ?? m.viewOnceMessageV2Extension?.message
    ?? m.documentWithCaptionMessage?.message ?? m;
}

interface MediaBit { msg: any; kind: "image" | "video" | "document" | "audio"; fileName: string; mime: string }
function mediaOf(m: any): MediaBit | null {
  const ext = (kind: MediaBit["kind"], fallback: string) => {
    const bit = m[`${kind}Message`];
    if (!bit) return null;
    return { msg: bit, kind, fileName: String(bit.fileName || fallback), mime: String(bit.mimetype || "application/octet-stream") } as MediaBit;
  };
  return ext("image", "whatsapp-image.jpg") ?? ext("video", "whatsapp-video.mp4") ?? ext("document", "whatsapp-file") ?? ext("audio", "whatsapp-audio.ogg");
}

async function downloadMedia(s: Session, original: any, media: MediaBit, maxBytes = MAX_DOWNLOAD): Promise<Buffer> {
  const declared = Number(media.msg.fileLength ?? 0);
  if (declared > maxBytes) throw new RangeError("too large");
  const fn = typeof s.sock.downloadMediaMessage === "function" ? s.sock.downloadMediaMessage.bind(s.sock) : baileysDownload;
  const buf = await fn(original, "buffer", {});
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf as Uint8Array);
  if (bytes.length > maxBytes) throw new RangeError("too large");
  return bytes;
}

async function handleMessage(botId: string, raw: any) {
  const bot = bots.byId(botId);
  const info = infoOf(botId);
  const s = await sessionOf(botId);
  if (!bot || !info || !s) return;
  const key = raw?.key;
  if (!key || key.fromMe || typeof key.remoteJid !== "string") return;
  const remoteJid = key.remoteJid;
  if (remoteJid === "status@broadcast" || remoteJid.endsWith("@newsletter") || remoteJid.endsWith("@broadcast")) return;
  const isGroup = remoteJid.endsWith("@g.us");
  const senderJid = normJid(isGroup ? (key.participantAlt ?? key.participant) : (key.remoteJidAlt ?? remoteJid));
  if (!senderJid) return;
  const m = unwrap(raw.message);
  const context = m.extendedTextMessage?.contextInfo;
  const text = String(
    m.conversation ?? m.extendedTextMessage?.text ?? m.imageMessage?.caption ?? m.videoMessage?.caption ?? m.documentMessage?.caption ?? "",
  ).trim();
  const media = mediaOf(m);
  if (!text && !media) return;
  const who = String(raw.pushName ?? "").trim() || senderJid;
  const loc = users.localeOf(bot.userId);
  const isOwner = !!info.ownerJid && normJid(info.ownerJid) === senderJid;
  const botJid = normJid(s.sock.user?.id);

  if (isGroup) {
    const mentioned = !!botJid && ((context?.mentionedJid ?? []) as string[]).some((j) => normJid(j) === botJid);
    const quotedBot = !!botJid && normJid(context?.participant) === botJid && sentIds.has(String(context?.stanzaId ?? ""));
    let chatName = "";
    try { chatName = String((await s.sock.groupMetadata(remoteJid))?.subject ?? ""); } catch { /* metadata is best-effort */ }
    const said = await groupSaid(bot, "whatsapp", {
      chatId: remoteJid, chatName, sender: { id: senderJid, name: who },
      isOwner, text, addressed: mentioned || quotedBot, hasFile: !!media,
    }, (t) => post(botId, remoteJid, t, { botId }));
    if (said === "taken") keepTyping(botId, remoteJid);
    return;
  }

  const reply = (t: string) => post(botId, remoteJid, t, { botId });
  if (!info.ownerJid) {
    const code = text.replace(/^[!/]?start\s+/i, "").trim().toUpperCase();
    if (info.linkCode && code === info.linkCode) {
      patchInfo(botId, { ownerJid: senderJid, ownerName: who, linkCode: null });
      audit(bot.userId, "channel", `${bot.name}: WhatsApp linked`, bot.id);
      await reply(chText(loc, "✅ {bot} is linked to you here.", { bot: bot.name }));
    } else await reply(chText(loc, "🔒 To link this bot, send the code shown in Sklubot."));
    return;
  }
  if (!isOwner) {
    await strangerMessage(bot, "whatsapp", { id: senderJid, name: who, replyTo: remoteJid }, text, !!media, reply);
    return;
  }
  const say = (t: string) => post(botId, remoteJid, t, { botId });
  const yes = media ? null : answerWord(text);
  if (yes !== null) {
    const said = answerAsked(bot, yes, typeof context?.stanzaId === "string" ? context.stanzaId : null);
    if (said) { await say(said); return; }
  }
  const cmd = media ? undefined : /^[!/]([\p{L}]+)\s*$/u.exec(text)?.[1]?.toLowerCase();
  if (cmd && COMMANDS[cmd]) {
    if (COMMANDS[cmd] === "stop") stopAllWork(bot.id);
    await say(commandAnswer(bot, COMMANDS[cmd]));
    audit(bot.userId, "channel", `${bot.name}: WhatsApp !${cmd}`, bot.id);
    return;
  }
  const attachments: Attachment[] = [];
  if (media) {
    try {
      const bytes = await downloadMedia(s, raw, media);
      const name = media.fileName.replace(/[/\\\0]/g, "_").slice(0, 200) || "file";
      attachments.push({ ...storeBytes(bot.id, "uploads", name, bytes), mime: media.mime });
      audit(bot.userId, "channel", `${bot.name}: WhatsApp file received (${name})`, bot.id);
    } catch (err) {
      await say(chText(loc, err instanceof RangeError ? "This file is over 16 MB: send it from the app instead." : "I could not get this file. Try again, or send it from the app."));
      return;
    }
  }
  const sink = sinkTo(botId, remoteJid);
  if (!sink) return;
  if (normJid(info.ownerJid) !== senderJid) patchInfo(botId, { ownerJid: senderJid, ownerName: who });
  const out = ownerMessage(bot, "whatsapp", text, attachments, sink);
  if (out.paused) await say(chText(loc, "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.", { bot: bot.name }));
  else keepTyping(botId, remoteJid);
}

// ── Session lifecycle ──────────────────────────────────────────────────────────────────────────────────────────────

function handleUpsert(s: Session, payload: any) {
  if (payload?.type !== "notify" || !Array.isArray(payload.messages)) return;
  for (const msg of payload.messages) {
    s.chain = s.chain.then(() => handleMessage(s.botId, msg)).catch((err) => console.error("[whatsapp message]", (err as Error).message));
  }
}

async function startSession(botId: string) {
  stopSession(botId, false);
  const row = load(botId);
  if (!row) return;
  let creds: AuthenticationCreds = initAuthCreds();
  let keyData: KeyData = {};
  if (row.secret?.auth) {
    try {
      const parsed = JSON.parse(row.secret.auth, BufferJSON.reviver) as { creds?: AuthenticationCreds; keys?: KeyData };
      if (parsed?.creds) creds = parsed.creds;
      if (parsed?.keys && typeof parsed.keys === "object") keyData = parsed.keys;
    } catch { /* a torn secret restarts pairing rather than crashing the server */ }
  }
  const s: Session = {
    botId, sock: null, creds, keyData, stopped: false, online: false, tries: 0,
    chain: Promise.resolve(), persistTimer: null, reconnectTimer: null,
  };
  sessions.set(botId, s);
  let sock: any;
  try {
    sock = await socketFactory(authStateOf(s));
  } catch (err) {
    patchInfo(botId, { error: (err as Error).message.slice(0, 200) });
    scheduleReconnect(s);
    return;
  }
  if (s.stopped || sessions.get(botId) !== s) { try { sock.end?.(); } catch { /* already gone */ } return; }
  s.sock = sock;
  sock.ev.on("creds.update", () => schedulePersist(s));
  sock.ev.on("messages.upsert", (p: any) => handleUpsert(s, p));
  sock.ev.on("connection.update", (u: any) => {
    if (typeof u?.qr === "string" && u.qr) patchInfo(botId, { qr: u.qr });
    if (u?.connection === "open") {
      s.online = true;
      s.tries = 0;
      const cur = infoOf(botId);
      patchInfo(botId, {
        qr: null, error: null, number: phoneOf(sock.user?.id) ?? cur?.number ?? null,
        linkCode: cur && !cur.ownerJid && !cur.linkCode ? newLinkCode() : cur?.linkCode ?? null,
      });
    }
    if (u?.connection === "close") {
      s.online = false;
      const code = u.lastDisconnect?.error?.output?.statusCode ?? u.lastDisconnect?.error?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        patchInfo(botId, { qr: null, error: "WhatsApp logged this device out: reconnect it in the settings." });
        persistNow(s);
        return; // never auto-reconnect a logged-out session: it would loop a dead QR forever
      }
      if (!s.stopped) scheduleReconnect(s);
    }
  });
}

function scheduleReconnect(s: Session) {
  if (s.stopped || s.reconnectTimer) return;
  s.tries = Math.min(s.tries + 1, 6);
  const delay = Math.min(60_000, 1000 * 2 ** s.tries);
  s.reconnectTimer = setTimeout(() => {
    s.reconnectTimer = null;
    if (!s.stopped && sessions.get(s.botId) === s) void startSessionKeep(s.botId);
  }, delay);
  s.reconnectTimer.unref?.();
}

/** Reconnect keeps the same in-memory auth state (creds object) instead of reloading the row. */
async function startSessionKeep(botId: string) {
  const prev = sessions.get(botId);
  await startSession(botId);
  // startSession reloaded state from the sealed row; make sure the latest creds were flushed first.
  if (prev) persistNow(prev);
}

function stopSession(botId: string, endSocket = true) {
  const s = sessions.get(botId);
  if (!s) return;
  s.stopped = true;
  s.online = false;
  if (s.reconnectTimer) { clearTimeout(s.reconnectTimer); s.reconnectTimer = null; }
  persistNow(s);
  sessions.delete(botId);
  if (endSocket) { try { s.sock?.end?.(); } catch { /* already closed */ } }
}

// ── The channel object (channelroutes.ts, routinedelivery.ts) ────────────────────────────────────────────────────

export const whatsapp = {
  status(bot: BotRecord): WhatsappChannelStatus {
    const i = infoOf(bot.id);
    const s = sessions.get(bot.id);
    let qr: string | null = null;
    if (i?.qr && !i.ownerJid) { try { qr = qrSvg(i.qr); } catch { qr = null; } }
    return {
      connected: !!i, number: i?.number ?? null, linked: !!i?.ownerJid,
      linkCode: i && !i.ownerJid ? i.linkCode : null, online: !!s?.online, qrSvg: qr, error: i?.error ?? null,
    };
  },
  /** Opens (or reuses) the linked-device session; the QR/pairing state comes back through status(). */
  async connect(bot: BotRecord): Promise<WhatsappChannelStatus> {
    const existing = infoOf(bot.id);
    if (!existing) {
      const fresh: Info = { ownerJid: null, ownerName: null, linkCode: newLinkCode(), number: null, qr: null, error: null };
      channelStore.set(bot.id, "whatsapp", { auth: "" } satisfies Secret, fresh);
    }
    if (!sessions.get(bot.id)) {
      await startSession(bot.id).catch((err) => console.error("[whatsapp start]", (err as Error).message));
    }
    audit(bot.userId, "channel", `${bot.name}: WhatsApp device connecting`, bot.id);
    return whatsapp.status(bot);
  },
  async disconnect(bot: BotRecord) {
    const s = sessions.get(bot.id);
    stopSession(bot.id);
    channelStore.remove(bot.id, "whatsapp");
    asked.delete(bot.id);
    if (s?.sock) {
      try { await s.sock.logout?.(); } catch { /* the local removal above is what matters */ }
      try { s.sock.end?.(); } catch { /* already closed */ }
    }
    audit(bot.userId, "channel", `${bot.name}: WhatsApp disconnected`, bot.id);
  },
  start() {
    for (const id of channelStore.botsWith("whatsapp")) if (bots.byId(id)) void startSession(id).catch((err) => console.error("[whatsapp start]", (err as Error).message));
    onTurnEvent((e) => {
      const info = infoOf(e.bot.id);
      if (!info?.ownerJid || !sessions.get(e.bot.id)) return;
      if (e.type === "reply" && ownerWindowOf(e.bot.id) === "whatsapp") return;
      if (e.type === "reply" && !phonesWanted(e.runId)) return;
      const loc = users.localeOf(e.bot.userId);
      void (async () => {
        if (e.type === "waiting") {
          const answerable = !!e.approvalId && !onlyInApp(e.approvalId, e.tool ?? "");
          const hint = !e.approvalId ? "" : answerable ? chText(loc, "Answer “yes” or “no” (as a reply to this message if several questions wait).") : chText(loc, "🔒 Answer in the app.");
          const msgId = await post(e.bot.id, info.ownerJid!, `⏳ ${e.text}${hint ? `\n${hint}` : ""}`, { botId: e.bot.id });
          if (answerable) asked.set(e.bot.id, [...(asked.get(e.bot.id) ?? []), { approvalId: e.approvalId!, msgId }].slice(-20));
          return;
        }
        await post(e.bot.id, info.ownerJid!, e.text, { botId: e.bot.id });
      })().catch((err) => console.error("[whatsapp notify]", (err as Error).message));
    });
  },
  stopAll() { for (const id of [...sessions.keys()]) stopSession(id); },
  /** The owner's conversation with the bot's number, for a routine's result (routinedelivery.ts); false when not linked. */
  async toOwner(bot: BotRecord, text: string): Promise<boolean> {
    const info = infoOf(bot.id);
    if (!info?.ownerJid) return false;
    return (await post(bot.id, info.ownerJid, text, { botId: bot.id })) !== null;
  },
};

// A group's replies go back to the group (no join step: a linked device already sees its account's groups).
registerGroupSink("whatsapp", (bot, g) => (load(bot.id) ? { text: async (t: string) => { await post(bot.id, g.chatId, t, { botId: bot.id }); } } : null));
// « Renvoyer » sends the kept text again to the same conversation; throws while WhatsApp refuses.
registerResender("whatsapp", async (bot, target, text) => {
  const s = await sessionOf(bot.id);
  if (!s) throw new WhatsAppError("WhatsApp is not connected.");
  for (const part of splitMessage(text, MAX_TEXT)) await s.sock.sendMessage(target.chat, { text: part });
});
// An approved person's replies go to their conversation with the bot's number; they hear when the owner approves them.
registerContactSink("whatsapp", (bot, c: ContactRecord) => (c.replyTo ? sinkTo(bot.id, c.replyTo) : null));
onApproved("whatsapp", (bot, c) => { if (c.replyTo) void sinkTo(bot.id, c.replyTo)?.text(chText(users.localeOf(bot.userId), "✅ The owner approved you: you can now write to {bot}.", { bot: bot.name })); });
// Groups the bot was added to while away are seen again through the next (notify) messages there;
// groupSaid (channelgroups.ts) decides from Sklubot's own switched-on list, live.
