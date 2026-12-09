/**
 * The rules of the phone's real push notifications, without React or native modules (src/notify/push.ts does the
 * platform work; server/src/mobilepush.ts builds the messages). Kept apart so the unit tests can check them.
 */

/** Android channels (server mobilepush.ts channelOf sends the same ids). Made once at start; the user tunes each in the phone's settings. */
export const CHANNELS = ["bots", "approvals", "calls", "summary"] as const;
export type ChannelId = (typeof CHANNELS)[number];

/** Notification categories = the action buttons (iOS UNNotificationCategory, Android notification actions). */
export const CATEGORY = { approval: "approval", message: "message", call: "call" } as const;
export const ACTION = { allow: "allow", deny: "deny", reply: "reply", answer: "answer", decline: "decline" } as const;
/** What expo-notifications reports for a plain tap on the notification (not a button). */
export const DEFAULT_ACTION = "expo.modules.notifications.actions.DEFAULT";

export interface CategorySpec {
  id: string;
  actions: Array<{ identifier: string; buttonTitle: string; textInput?: { submitButtonTitle: string; placeholder: string }; options: { opensAppToForeground: boolean; isAuthenticationRequired?: boolean; isDestructive?: boolean } }>;
}

/**
 * The categories, for one platform.
 * - iOS: every button opens the app (`opensAppToForeground`), because a button that does not open it is lost when the app
 *   was closed (expo-notifications NotificationAction.options), and « Autoriser » / « Refuser » need the phone unlocked
 *   (`isAuthenticationRequired`, UNNotificationActionOptions.authenticationRequired): nobody answers an approval from a
 *   locked phone.
 * - Android: the buttons work without opening the app (the background notification task runs them, push.ts). The
 *   « approvals » channel hides its content and buttons on a secure lock screen (lockscreenVisibility PRIVATE), so an
 *   approval is answered only once the phone is unlocked there too.
 */
export function categorySpecs(os: "ios" | "android", t: (k: "push.allow" | "push.deny" | "push.reply" | "push.replySend" | "push.replyPlaceholder" | "push.answer" | "push.decline") => string): CategorySpec[] {
  const ios = os === "ios";
  return [
    { id: CATEGORY.approval, actions: [
      { identifier: ACTION.allow, buttonTitle: t("push.allow"), options: { opensAppToForeground: ios, isAuthenticationRequired: true } },
      { identifier: ACTION.deny, buttonTitle: t("push.deny"), options: { opensAppToForeground: ios, isAuthenticationRequired: true, isDestructive: true } },
    ] },
    { id: CATEGORY.message, actions: [
      { identifier: ACTION.reply, buttonTitle: t("push.reply"), textInput: { submitButtonTitle: t("push.replySend"), placeholder: t("push.replyPlaceholder") }, options: { opensAppToForeground: ios } },
    ] },
    { id: CATEGORY.call, actions: [
      { identifier: ACTION.answer, buttonTitle: t("push.answer"), options: { opensAppToForeground: true } },
      { identifier: ACTION.decline, buttonTitle: t("push.decline"), options: { opensAppToForeground: false, isDestructive: true } },
    ] },
  ];
}

export interface PushData { kind?: string; botId?: string; approvalId?: string; action?: string; call?: boolean; title?: string; body?: string; url?: string; tag?: string }

/** The data of a notification, whatever form it arrived in (a JSON string on Android headless messages). */
export function pushData(raw: unknown): PushData {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  if (typeof r.dataString === "string") { try { return pushData(JSON.parse(r.dataString)); } catch { return {}; } }
  if (r.body && typeof r.body === "object" && !("kind" in r)) return pushData(r.body); // some Android payloads nest the data
  const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : undefined);
  return { kind: s("kind"), botId: s("botId"), approvalId: s("approvalId"), action: s("action"), call: r.call === true || r.call === "true", title: s("title"), body: s("body"), url: s("url"), tag: s("tag") };
}

export type Intent =
  | { type: "approve" | "deny"; action: string; botId?: string }
  | { type: "reply"; botId: string; text: string }
  | { type: "answer" | "open"; botId: string }
  | { type: "decline" }
  | { type: "none" };

/** What a tap (or a button) on a notification asks for. */
export function intentOf(actionIdentifier: string, data: PushData, userText?: string): Intent {
  if (actionIdentifier === ACTION.allow || actionIdentifier === ACTION.deny) return data.action ? { type: actionIdentifier === ACTION.allow ? "approve" : "deny", action: data.action, botId: data.botId } : data.botId ? { type: "open", botId: data.botId } : { type: "none" };
  if (actionIdentifier === ACTION.reply) return data.botId && userText?.trim() ? { type: "reply", botId: data.botId, text: userText.trim().slice(0, 4000) } : data.botId ? { type: "open", botId: data.botId } : { type: "none" };
  if (actionIdentifier === ACTION.decline) return { type: "decline" };
  if (actionIdentifier === ACTION.answer || (data.call && data.botId)) return data.botId ? { type: "answer", botId: data.botId } : { type: "none" };
  return data.botId ? { type: "open", botId: data.botId } : { type: "none" };
}

/** The request « Autoriser » / « Refuser » sends with the app's session (server mobilepushroutes.ts POST /push/action). */
export const actionRequest = (intent: Extract<Intent, { type: "approve" | "deny" }>) => ({ path: "/push/action", body: { action: intent.action, decision: intent.type === "approve" ? "allow" : "deny" } });

/** sklubot://call/<botId>: an incoming call answered (from the native full-screen notification or a deep link). */
export function parseCallUrl(url: string): string | null {
  const m = /^sklubot:\/\/call\/([A-Za-z0-9_-]{1,64})(?:[?#].*)?$/.exec(url.trim());
  return m ? m[1] : null;
}

/**
 * The ~15-minute background check stays as a fallback: it runs only when this phone has no working push registration
 * (no Expo project id in the build, notifications refused for push, the server too old to accept the token) or the last
 * successful registration is over a week old.
 */
export const PUSH_FRESH_MS = 7 * 86_400_000;
export const pollingNeeded = (registeredAt: number | null, now = Date.now()) => !registeredAt || now - registeredAt > PUSH_FRESH_MS;
