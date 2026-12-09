/**
 * Real push notifications (FCM on Android, APNs on iOS) through Expo's push service — the primary path; the ~15-minute
 * background check of src/notify/index.ts stays only as a fallback (pushRules.ts pollingNeeded).
 *
 * - The app asks the system for permission (Android 13+ POST_NOTIFICATIONS runtime prompt, iOS prompt), gets its Expo push
 *   token (https://docs.expo.dev/push-notifications/push-notifications-setup/: getExpoPushTokenAsync needs the EAS project
 *   id) and gives it to the server (POST /api/push/mobile, server/src/mobilepushroutes.ts), which sends through
 *   https://exp.host/--/api/v2/push/send. The token is removed from the server at sign-out and with the account.
 * - Categories (pushRules.ts categorySpecs): « Autoriser » / « Refuser » on an approval (signed one-use action, sent back
 *   with the session to POST /api/push/action), « Répondre » typed in a reply notification, « Répondre » / « Refuser » on
 *   a bot's call.
 * - A bot's call on Android is a data-only message: the background notification task shows the incoming call with the
 *   voice module (full-screen when Android allows it) or, without it, a heads-up notification on the « calls » channel.
 * Docs: https://docs.expo.dev/versions/v58.0.0/sdk/notifications/ (setNotificationCategoryAsync, registerTaskAsync,
 * setNotificationChannelAsync, getExpoPushTokenAsync).
 */
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { ApiClient } from "../api/client";
import { t } from "../i18n";
import { loadOrigin, loadToken } from "../state/session";
import { voiceNative } from "../voice/native";
import { actionRequest, CATEGORY, categorySpecs, intentOf, pollingNeeded, pushData, type Intent, type PushData } from "./pushRules";

export const PUSH_TASK = "sklubot-push";
const REG_KEY = "sklubot.push";
interface Registration { token: string; origin: string; at: number }

async function readRegistration(): Promise<Registration | null> {
  try { const raw = await SecureStore.getItemAsync(REG_KEY); return raw ? (JSON.parse(raw) as Registration) : null; } catch { return null; }
}
const writeRegistration = (r: Registration | null) => (r ? SecureStore.setItemAsync(REG_KEY, JSON.stringify(r)) : SecureStore.deleteItemAsync(REG_KEY)).catch(() => undefined);

/** Whether the periodic background check is still needed on this phone (no working push registration for this server). */
export async function needsPolling(origin: string | null): Promise<boolean> {
  const r = await readRegistration();
  return !r || r.origin !== origin || pollingNeeded(r.at);
}

const projectId = (): string | undefined => {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId || (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId || undefined;
};

let channelsReady = false;
/** The Android channels the server's messages name (server mobilepush.ts channelOf). */
export async function ensureChannels() {
  if (channelsReady || Platform.OS !== "android") return;
  const I = Notifications.AndroidImportance, V = Notifications.AndroidNotificationVisibility;
  await Notifications.setNotificationChannelAsync("bots", { name: t("notify.channel"), importance: I.HIGH, vibrationPattern: [0, 200, 120, 200] });
  await Notifications.setNotificationChannelAsync("approvals", { name: t("push.channel.approvals"), importance: I.HIGH, lockscreenVisibility: V.PRIVATE, vibrationPattern: [0, 250, 120, 250] });
  await Notifications.setNotificationChannelAsync("calls", { name: t("push.channel.calls"), importance: I.MAX, lockscreenVisibility: V.PUBLIC, vibrationPattern: [0, 600, 400, 600, 400, 600] });
  await Notifications.setNotificationChannelAsync("summary", { name: t("push.channel.summary"), importance: I.DEFAULT });
  channelsReady = true;
}

let categoriesReady = false;
export async function ensureCategories() {
  if (categoriesReady) return;
  const os = Platform.OS === "ios" ? "ios" : "android";
  for (const c of categorySpecs(os, t)) await Notifications.setNotificationCategoryAsync(c.id, c.actions);
  categoriesReady = true;
}

/**
 * Registers this phone for push with the signed-in server. Quiet when it cannot (no project id in a local build,
 * permission refused, an old server without the route): the background check then keeps working as before.
 */
export async function registerPush(call: (method: string, path: string, body?: unknown) => Promise<unknown>, origin: string): Promise<boolean> {
  try {
    await ensureChannels();
    await ensureCategories();
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== "granted") return false;
    const id = projectId();
    if (!id) return false;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
    await call("POST", "/push/mobile", { token, platform: Platform.OS === "ios" ? "ios" : "android", label: deviceLabel(), appVersion: Application.nativeApplicationVersion ?? "" });
    await writeRegistration({ token, origin, at: Date.now() });
    await Notifications.registerTaskAsync(PUSH_TASK).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** Removes this phone's token from the server (sign-out, notifications turned off in the app). */
export async function unregisterPush(call: ((method: string, path: string, body?: unknown) => Promise<unknown>) | null) {
  const r = await readRegistration();
  if (r && call) await call("POST", "/push/mobile/unregister", { token: r.token }).catch(() => undefined);
  await writeRegistration(null);
}

function deviceLabel(): string {
  const name = (Constants as unknown as { deviceName?: string }).deviceName;
  return (name || (Platform.OS === "ios" ? "iPhone" : "Android")).slice(0, 60);
}

// ── Answering from the notification ─────────────────────────────────────────────────────────────────────────────
async function backgroundClient(): Promise<ApiClient | null> {
  const origin = await loadOrigin();
  const token = origin ? await loadToken(origin) : null;
  return origin && token ? new ApiClient({ origin, token, timeoutMs: 20_000 }) : null;
}

/** A short local note when a button could not finish the job (expired, or the approval needs the app). */
async function note(body: string, data: PushData) {
  try { await Notifications.scheduleNotificationAsync({ content: { title: "Sklubot", body, data: { botId: data.botId } }, trigger: Platform.OS === "android" ? { channelId: "bots" } : null }); } catch { /* ignore */ }
}

/**
 * Runs what a button asked (approve, deny, reply). Returns the intent so the app can also navigate (open, answer).
 * Works with the app closed on Android (background task) and from the response listener when the app runs.
 */
export async function runIntent(intent: Intent, data: PushData, notificationId?: string): Promise<Intent> {
  if (intent.type === "approve" || intent.type === "deny" || intent.type === "reply" || intent.type === "decline") {
    if (notificationId) void Notifications.dismissNotificationAsync(notificationId).catch(() => undefined);
    if (data.call && data.botId) cancelIncomingCall(data.botId);
  }
  if (intent.type === "approve" || intent.type === "deny") {
    const client = await backgroundClient();
    if (!client) return intent;
    const req = actionRequest(intent);
    try {
      const r = await client.post<{ result: string }>(req.path, req.body);
      if (r.result === "open") await note(t("push.openToAnswer"), data);
    } catch { await note(t("push.openToAnswer"), data); }
  } else if (intent.type === "reply") {
    const client = await backgroundClient();
    if (!client) return intent;
    try { await client.post(`/bots/${encodeURIComponent(intent.botId)}/messages`, { text: intent.text }); } catch { await note(t("push.replyFailed"), data); }
  }
  return intent;
}

// ── Incoming calls (Android data-only messages) ─────────────────────────────────────────────────────────────────
export async function showIncomingCall(data: PushData) {
  if (!data.botId) return;
  const title = data.title || t("push.callTitle");
  const body = data.body || t("push.callBody");
  if (Platform.OS === "android" && voiceNative?.showIncomingCall) {
    try { voiceNative.showIncomingCall(data.botId, title, body, `sklubot://call/${data.botId}`, t("push.answer"), t("push.decline"), t("push.channel.calls")); return; } catch { /* the plain notification below */ }
  }
  await ensureChannels().catch(() => undefined);
  await ensureCategories().catch(() => undefined);
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: { botId: data.botId, kind: "call", call: true }, categoryIdentifier: CATEGORY.call, sound: "default", priority: Notifications.AndroidNotificationPriority.MAX },
    trigger: Platform.OS === "android" ? { channelId: "calls" } : null,
  }).catch(() => undefined);
}
export function cancelIncomingCall(botId: string) {
  try { voiceNative?.cancelIncomingCall?.(botId); } catch { /* ignore */ }
}

/** The background notification task: data-only messages (a call) and button taps with the app closed (Android). */
TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_TASK, async ({ data }) => {
  try {
    if (!data) return Notifications.BackgroundNotificationTaskResult.NoData;
    if ("actionIdentifier" in data) {
      const response = data as Notifications.NotificationResponse;
      const d = pushData(response.notification.request.content.data);
      await runIntent(intentOf(response.actionIdentifier, d, response.userText), d, response.notification.request.identifier);
      return Notifications.BackgroundNotificationTaskResult.NewData;
    }
    const d = pushData((data as { data?: unknown }).data);
    if (d.call && d.botId) { await showIncomingCall(d); return Notifications.BackgroundNotificationTaskResult.NewData; }
    return Notifications.BackgroundNotificationTaskResult.NoData;
  } catch {
    return Notifications.BackgroundNotificationTaskResult.Failed;
  }
});
