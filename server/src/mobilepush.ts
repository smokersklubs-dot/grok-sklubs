import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { q } from "./db.js";
import { needsFloorCode } from "./floorapproval.js";
import { fetchProblem, guardedFetch } from "./net.js";
import { securitySettings } from "./securitysettings.js";
import { approvals, clip, newId, now, rows } from "./store.js";

/**
 * Real push notifications for the phone app (mobile/), next to the browser's Web Push (push.ts, which decides WHAT is
 * sent and WHEN: kind switches, quiet hours, chat mute, the « bell » log; this file only delivers to phones).
 *
 * Delivery goes through Expo's push service, which forwards to Firebase Cloud Messaging (Android) and to the Apple Push
 * Notification service (iOS) with the credentials the owner uploaded to their Expo project (docs/STORES.md, « Push »):
 *   POST https://exp.host/--/api/v2/push/send, a JSON array of at most 100 messages
 *   (https://docs.expo.dev/push-notifications/sending-notifications/#http2-api), each answered by a ticket
 *   { status: "ok" } or { status: "error", details: { error: "DeviceNotRegistered" | … } }; DeviceNotRegistered means
 *   the app was removed or its token changed: the token is deleted at once (same page, « Individual errors »).
 *   With "Enhanced security for push notifications" on in the Expo project, EXPO_ACCESS_TOKEN is sent as a Bearer token.
 * Message fields used (same page, « Message request format »): to, title, body, data, sound, ttl, priority, channelId
 * (Android channel), categoryId (the action buttons), interruptionLevel (iOS 15 « time-sensitive » for calls and approvals,
 * « passive » for the daily summary), _contentAvailable (an Android call is a data-only message the app turns into its
 * incoming-call notification, mobile/src/notify/push.ts).
 *
 * Nothing secret travels in a notification: the text the user would see anyway, the bot's id, and for an approval a
 * short-lived signed action (15 minutes, one approval, one account, used once) that the app sends back WITH its session to
 * POST /api/push/action. The signature is an HMAC-SHA-256 with a key derived from SESSION_SECRET; the token alone opens
 * nothing (the route needs the session), it only proves which approval the notification was about and makes a second tap
 * answer with the first result.
 */

export type MobilePlatform = "ios" | "android";
export interface MobileDevice { id: string; platform: MobilePlatform; label: string; appVersion: string; enabled: boolean; createdAt: number; lastOkAt: number | null; failures: number }
interface TokenRow { id: string; user_id: string; token: string; platform: string; label: string; app_version: string; enabled: number; created_at: number; last_ok_at: number | null; failures: number }

const TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,200}\]$/;
export const MAX_DEVICES = 20;
const toDevice = (r: TokenRow): MobileDevice => ({ id: r.id, platform: r.platform === "ios" ? "ios" : "android", label: r.label, appVersion: r.app_version, enabled: !!r.enabled, createdAt: r.created_at, lastOkAt: r.last_ok_at, failures: r.failures });

export class MobilePushError extends Error { constructor(public status: 400 | 404 | 409, message: string) { super(message); } }

export const mobilePush = {
  list: (userId: string) => q.all<TokenRow>("SELECT * FROM mobile_push_tokens WHERE user_id = ? ORDER BY created_at", userId).map(toDevice),
  /** Saves the app's token for this account (a token that belonged to another account on the same phone moves over). */
  register(userId: string, f: { token: unknown; platform: unknown; label?: unknown; appVersion?: unknown }): MobileDevice {
    const token = String(f.token ?? "").trim();
    if (!TOKEN_RE.test(token)) throw new MobilePushError(400, "That is not a push token of the app.");
    const platform: MobilePlatform = f.platform === "ios" ? "ios" : f.platform === "android" ? "android" : (() => { throw new MobilePushError(400, "Unknown platform."); })();
    const label = clip(String(f.label ?? "").trim() || (platform === "ios" ? "iPhone" : "Android"), 60);
    const version = clip(String(f.appVersion ?? ""), 20);
    const existing = q.get<TokenRow>("SELECT * FROM mobile_push_tokens WHERE token = ?", token);
    if (existing) {
      q.run("UPDATE mobile_push_tokens SET user_id = ?, platform = ?, label = ?, app_version = ?, enabled = 1, failures = 0 WHERE id = ?", userId, platform, label, version, existing.id);
      return toDevice(q.get<TokenRow>("SELECT * FROM mobile_push_tokens WHERE id = ?", existing.id)!);
    }
    const count = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM mobile_push_tokens WHERE user_id = ?", userId)?.n ?? 0;
    if (count >= MAX_DEVICES) {
      // The oldest phone makes room (a phone reinstalled many times leaves old tokens behind until Expo reports them).
      const oldest = q.get<{ id: string }>("SELECT id FROM mobile_push_tokens WHERE user_id = ? ORDER BY COALESCE(last_ok_at, created_at) LIMIT 1", userId);
      if (oldest) q.run("DELETE FROM mobile_push_tokens WHERE id = ?", oldest.id);
    }
    const id = newId("mph");
    q.run("INSERT INTO mobile_push_tokens (id, user_id, token, platform, label, app_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, userId, token, platform, label, version, now());
    return toDevice(q.get<TokenRow>("SELECT * FROM mobile_push_tokens WHERE id = ?", id)!);
  },
  unregister: (userId: string, token: string) => q.run("DELETE FROM mobile_push_tokens WHERE user_id = ? AND token = ?", userId, token).changes > 0,
  remove: (userId: string, id: string) => q.run("DELETE FROM mobile_push_tokens WHERE user_id = ? AND id = ?", userId, id).changes > 0,
  setEnabled(userId: string, id: string, on: boolean): MobileDevice | null {
    if (!q.run("UPDATE mobile_push_tokens SET enabled = ? WHERE user_id = ? AND id = ?", on ? 1 : 0, userId, id).changes) return null;
    return toDevice(q.get<TokenRow>("SELECT * FROM mobile_push_tokens WHERE id = ?", id)!);
  },
  /** The phones a notification goes to. */
  targets: (userId: string) => q.all<TokenRow>("SELECT * FROM mobile_push_tokens WHERE user_id = ? AND enabled = 1", userId),
};

// ── Signed actions (« Autoriser » / « Refuser » from the notification) ────────────────────────────────────────────
export const ACTION_TTL_MS = 15 * 60_000;
const actionKey = () => createHmac("sha256", config.sessionSecret || "dev").update("sklubot push action v1").digest();
const sig = (payload: string) => createHmac("sha256", actionKey()).update(payload).digest("base64url");

export function signAction(userId: string, approvalId: string, at = now()): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, a: approvalId, e: at + ACTION_TTL_MS, j: randomBytes(9).toString("base64url") })).toString("base64url");
  return `${payload}.${sig(payload)}`;
}

/** The approval and the one-use id of a valid action of this account, or why not. */
export function readAction(token: string, userId: string, at = now()): { ok: true; approvalId: string; jti: string } | { ok: false; reason: "invalid" | "expired" } {
  const [payload, mac] = String(token ?? "").split(".");
  if (!payload || !mac) return { ok: false, reason: "invalid" };
  const want = Buffer.from(sig(payload)), got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "invalid" };
  let p: { u?: unknown; a?: unknown; e?: unknown; j?: unknown };
  try { p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { return { ok: false, reason: "invalid" }; }
  if (p.u !== userId || typeof p.a !== "string" || typeof p.j !== "string" || typeof p.e !== "number") return { ok: false, reason: "invalid" };
  if (p.e < at) return { ok: false, reason: "expired" };
  return { ok: true, approvalId: p.a, jti: p.j };
}

/** The first result of an action already used, or null. */
export const actionResult = (jti: string, userId: string) => q.get<{ result: string }>("SELECT result FROM push_action_uses WHERE jti = ? AND user_id = ?", jti, userId)?.result ?? null;
export function rememberAction(jti: string, userId: string, result: string, at = now()) {
  q.run("INSERT OR IGNORE INTO push_action_uses (jti, user_id, result, used_at) VALUES (?, ?, ?, ?)", jti, userId, result, at);
  q.run("DELETE FROM push_action_uses WHERE used_at < ?", at - 86_400_000);
}

/**
 * Whether an approval may be answered straight from the notification: still pending, and not one that needs more than a
 * tap — an irreversible action, or one behind the owner's second-factor floor (floorapproval.ts). Those open the app.
 */
export function quickApprovable(userId: string, approvalId: string): boolean {
  const a = approvals.byId(approvalId);
  if (!a || a.userId !== userId || a.status !== "pending") return false;
  const row = rows.get(a.botId, a.generation, a.seq);
  const card = row?.body.kind === "card" && row.body.card.type === "approval" ? row.body.card : null;
  if (!card || card.irreversible) return false;
  if (securitySettings.get(userId).floorSecondFactor && needsFloorCode(card)) return false;
  return true;
}

// ── Messages ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** What push.ts hands over (already decided to be sent). */
export interface MobileNote { kind: string; title: string; body: string; botId?: string; tag: string; url: string; approvalId?: string }
export interface ExpoMessage {
  to: string; title?: string; body?: string; data: Record<string, unknown>; sound?: "default" | null; ttl: number; priority: "default" | "normal" | "high";
  channelId?: string; categoryId?: string; interruptionLevel?: "active" | "passive" | "time-sensitive"; _contentAvailable?: boolean;
}

/** Android channels made by the app (mobile/src/notify/push.ts CHANNELS); the user can tune each in the phone's settings. */
export const channelOf = (kind: string) => (kind === "needs" ? "approvals" : kind === "call" ? "calls" : kind === "digest" || kind === "announce" ? "summary" : "bots");

export function expoMessage(device: Pick<TokenRow, "token" | "platform" | "user_id">, n: MobileNote): ExpoMessage {
  const urgent = n.kind === "needs" || n.kind === "call" || n.kind === "test" || n.kind === "sentinel" || n.kind === "security";
  const data: Record<string, unknown> = { kind: n.kind, tag: n.tag, url: n.url, ...(n.botId ? { botId: n.botId } : {}) };
  const msg: ExpoMessage = {
    to: device.token, title: clip(n.title, 80), body: clip(n.body.replace(/\s+/g, " ").trim(), 300), data, sound: "default",
    ttl: n.kind === "call" ? 60 : n.kind === "needs" ? 3600 : 24 * 3600, priority: urgent ? "high" : "default", channelId: channelOf(n.kind),
    interruptionLevel: n.kind === "call" || n.kind === "needs" ? "time-sensitive" : n.kind === "digest" ? "passive" : "active",
  };
  if (n.kind === "needs" && n.approvalId && quickApprovable(device.user_id, n.approvalId)) {
    data.approvalId = n.approvalId;
    data.action = signAction(device.user_id, n.approvalId);
    msg.categoryId = "approval";
  } else if (n.kind === "reply" && n.botId) msg.categoryId = "message"; // « Répondre » typed in the notification
  if (n.kind === "call") {
    data.call = true;
    if (device.platform === "android") {
      // Data only: the app shows the incoming call itself (full-screen when Android lets it, otherwise a heads-up
      // notification on the « calls » channel), mobile/src/notify/push.ts.
      data.title = msg.title; data.body = msg.body;
      delete msg.title; delete msg.body; delete msg.sound; delete msg.channelId; delete msg.interruptionLevel;
      msg._contentAvailable = true;
    } else msg.categoryId = "call";
  }
  return msg;
}

// ── Sending ───────────────────────────────────────────────────────────────────────────────────────────────────────
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => guardedFetch(url, init);
/** Tests only: a fake Expo push service. */
export const setExpoFetch = (f: Fetcher | null) => { fetcher = f ?? ((url, init) => guardedFetch(url, init)); };
const expoUrl = () => (process.env.EXPO_PUSH_URL || "https://exp.host/--/api/v2/push/send").trim();

/** Sends one notification to the given phones. Returns how many Expo accepted. */
export async function sendMobile(devices: TokenRow[], n: MobileNote): Promise<number> {
  if (!devices.length) return 0;
  let ok = 0;
  for (let i = 0; i < devices.length; i += 100) {
    const batch = devices.slice(i, i + 100);
    const messages = batch.map((d) => expoMessage(d, n));
    try {
      const token = process.env.EXPO_ACCESS_TOKEN?.trim();
      const res = await fetcher(expoUrl(), {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(15_000),
        headers: { "content-type": "application/json", accept: "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(messages),
      });
      const j = await res.json().catch(() => null) as { data?: Array<{ status?: string; details?: { error?: string } }> } | null;
      if (!res.ok || !Array.isArray(j?.data)) { for (const d of batch) q.run("UPDATE mobile_push_tokens SET failures = failures + 1 WHERE id = ?", d.id); continue; }
      j!.data!.forEach((t, k) => {
        const d = batch[k];
        if (!d) return;
        if (t?.status === "ok") { ok++; q.run("UPDATE mobile_push_tokens SET last_ok_at = ?, failures = 0 WHERE id = ?", now(), d.id); return; }
        if (t?.details?.error === "DeviceNotRegistered") { q.run("DELETE FROM mobile_push_tokens WHERE id = ?", d.id); return; }
        q.run("UPDATE mobile_push_tokens SET failures = failures + 1 WHERE id = ?", d.id);
      });
    } catch (err) {
      for (const d of batch) q.run("UPDATE mobile_push_tokens SET failures = failures + 1 WHERE id = ?", d.id);
      if (!fetchProblem(err)) console.error("[mobile push]", (err as Error)?.message ?? err);
    }
  }
  return ok;
}
