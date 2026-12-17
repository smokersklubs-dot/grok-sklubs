import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { liveActivitySettings, providerToken, sendApnsRequest, deadToken, type ApnsSettings } from "./liveactivity.js";
import { guardedFetch } from "./net.js";
import { nativeNotificationData, type NativePushRegistration } from "./clientshared/nativePushContract.js";
import type { Locale } from "./clientshared/locales.js";

/** Apple and Google direct delivery. No Expo relay, no custom provider URLs, no secrets in the application. */
export interface FcmSettings { projectId: string; clientEmail: string; privateKey: string; appIds: string[] }
export type NativeProvider = { platform: "ios"; settings: ApnsSettings } | { platform: "android"; settings: FcmSettings };
export function nativeProvider(reg: Pick<NativePushRegistration, "platform" | "appId" | "environment">, env = process.env): NativeProvider | null {
  if (reg.platform === "ios") {
    const s = liveActivitySettings({ ...env, LIVE_ACTIVITY_PUSH: env.NATIVE_APNS_PUSH });
    return s.enabled && s.bundleId === reg.appId && s.sandbox === (reg.environment === "sandbox") ? { platform: "ios", settings: s } : null;
  }
  if (env.NATIVE_FCM_PUSH !== "1" || reg.environment !== "production" || !env.NATIVE_FCM_SERVICE_ACCOUNT_FILE) return null;
  const appIds = (env.NATIVE_FCM_APP_IDS ?? "").split(",").map(x => x.trim()).filter(Boolean);
  if (!appIds.includes(reg.appId)) return null;
  try {
    const raw = JSON.parse(readFileSync(env.NATIVE_FCM_SERVICE_ACCOUNT_FILE, "utf8")) as Record<string, unknown>;
    if (raw.type !== "service_account" || typeof raw.project_id !== "string" || !/^[a-z][a-z0-9-]{4,62}$/.test(raw.project_id) ||
        typeof raw.client_email !== "string" || !/^[^\s@]+@[^\s@]+$/.test(raw.client_email) ||
        typeof raw.private_key !== "string" || createPrivateKey(raw.private_key).asymmetricKeyType !== "rsa") return null;
    return { platform: "android", settings: { projectId: raw.project_id, clientEmail: raw.client_email, privateKey: raw.private_key, appIds } };
  } catch { return null; }
}

const TEXT: Record<Locale, [string,string]> = {
  fr: ["Une activité t’attend dans SKLUBOT.", "Vérification des notifications SKLUBOT."],
  en: ["An activity is waiting for you in SKLUBOT.", "SKLUBOT notification test."],
  es: ["Una actividad te espera en SKLUBOT.", "Prueba de notificaciones SKLUBOT."],
  de: ["Eine Aktivität wartet in SKLUBOT auf dich.", "SKLUBOT-Benachrichtigungstest."],
  it: ["Un’attività ti aspetta in SKLUBOT.", "Test delle notifiche SKLUBOT."],
  pt: ["Uma atividade espera por ti no SKLUBOT.", "Teste de notificações SKLUBOT."],
  zh: ["SKLUBOT 中有一项活动等待你查看。", "SKLUBOT 通知测试。"],
  ja: ["SKLUBOT であなたを待っているアクティビティがあります。", "SKLUBOT 通知のテスト。"],
  ar: ["هناك نشاط بانتظارك في SKLUBOT.", "اختبار إشعارات SKLUBOT."],
  hi: ["SKLUBOT में एक गतिविधि आपका इंतज़ार कर रही है।", "SKLUBOT सूचना टेस्ट।"],
};
export function nativeAlert(locale: Locale, test = false) {
  return { title: "SKLUBOT", body: (TEXT[locale] ?? TEXT.en)[test ? 1 : 0] };
}
export function apnsAlertPayload(locale: Locale, test = false) {
  return { aps: { alert: nativeAlert(locale,test), sound: "default" }, ...nativeNotificationData() };
}
export function fcmAlertPayload(token: string, appId: string, locale: Locale, test = false) {
  return { message: { token, notification: nativeAlert(locale,test), data: nativeNotificationData(),
    android: { restricted_package_name: appId, priority: "HIGH", ttl: "300s", notification: { channel_id: "bots", sound: "default", visibility: "PRIVATE" } } } };
}

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
export function googleAssertion(s: FcmSettings, seconds: number): string {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const content = part({alg:"RS256",typ:"JWT"}) + "." + part({iss:s.clientEmail,scope:FCM_SCOPE,aud:GOOGLE_TOKEN_URL,iat:seconds,exp:seconds+3600});
  return content + "." + sign("RSA-SHA256", Buffer.from(content), s.privateKey).toString("base64url");
}
let access: { key: string; token: string; until: number } | null = null;
let pending: { key: string; promise: Promise<string> } | null = null;
async function googleToken(s: FcmSettings): Promise<string> {
  const key = createHash("sha256").update(s.projectId + "\n" + s.clientEmail + "\n" + s.privateKey).digest("hex");
  if (access?.key === key && access.until > Date.now() + 60_000) return access.token;
  if (pending?.key === key) return pending.promise;
  const promise = (async () => {
    const res = await guardedFetch(GOOGLE_TOKEN_URL, {
      method:"POST", redirect:"manual", signal:AbortSignal.timeout(15_000),
      headers:{"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer", assertion:googleAssertion(s,Math.floor(Date.now()/1000))}).toString(),
    });
    if (!res.ok) { await res.body?.cancel().catch(()=>{}); throw new Error("FCM authentication failed"); }
    const value = await res.json() as {access_token?:unknown; expires_in?:unknown};
    if (typeof value.access_token !== "string" || !value.access_token || typeof value.expires_in !== "number" || !Number.isFinite(value.expires_in) || value.expires_in <= 0) throw new Error("Invalid FCM authentication response");
    access = {key,token:value.access_token,until:Date.now()+Math.min(value.expires_in,3600)*1000};
    return value.access_token;
  })();
  pending = {key,promise};
  try { return await promise; } finally { if (pending?.promise === promise) pending = null; }
}
export type NativeDelivery = "accepted" | "invalid" | "failed";
export function fcmUnregistered(body: unknown): boolean {
  const e = (body as {error?:{details?:unknown[]}} | null)?.error;
  return Array.isArray(e?.details) && e.details.some(d => !!d && typeof d === "object" &&
    (d as Record<string,unknown>)["@type"] === "type.googleapis.com/google.firebase.fcm.v1.FcmError" &&
    (d as {errorCode?:unknown}).errorCode === "UNREGISTERED");
}
export async function deliverNative(provider: NativeProvider, reg: NativePushRegistration, locale: Locale, test = false): Promise<NativeDelivery> {
  try {
    if (provider.platform === "ios") {
      const s = provider.settings;
      const response = await sendApnsRequest({
        host: s.sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com",
        path: "/3/device/" + reg.token,
        headers: {":method":"POST","apns-push-type":"alert","apns-topic":s.bundleId,"apns-priority":"10",
          "apns-expiration":String(Math.floor(Date.now()/1000)+300), authorization:"bearer "+providerToken(s),"content-type":"application/json"},
        body: JSON.stringify(apnsAlertPayload(locale,test)),
      });
      return response.status === 200 ? "accepted" : deadToken(response.status,response.reason) ? "invalid" : "failed";
    }
    const s = provider.settings;
    const token = await googleToken(s);
    const response = await guardedFetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(s.projectId)+"/messages:send",{
      method:"POST",redirect:"manual",signal:AbortSignal.timeout(15_000),
      headers:{authorization:"Bearer "+token,"content-type":"application/json"},
      body:JSON.stringify(fcmAlertPayload(reg.token,reg.appId,locale,test)),
    });
    if (response.status === 401) access = null;
    if (response.ok) { await response.body?.cancel().catch(()=>{}); return "accepted"; }
    const body = await response.json().catch(()=>null);
    return fcmUnregistered(body) ? "invalid" : "failed";
  } catch { return "failed"; }
}
