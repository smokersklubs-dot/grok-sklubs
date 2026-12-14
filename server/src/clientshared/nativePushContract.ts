/** Non-secret wire contract. The phone must never send a provider URL or credential file. */
export type NativePushPlatform = "ios" | "android";
export type NativePushEnvironment = "production" | "sandbox";
export interface NativePushRegistration {
  platform: NativePushPlatform;
  appId: string;
  environment: NativePushEnvironment;
  token: string;
}
export interface NativePushStatus {
  available: boolean;
  registered: boolean;
  enabled: boolean;
}
export function normalizeNativeRegistration(value: unknown): NativePushRegistration | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Partial<NativePushRegistration>;
  if (r.platform !== "ios" && r.platform !== "android") return null;
  if (typeof r.appId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,154}$/.test(r.appId)) return null;
  if (r.environment !== "production" && r.environment !== "sandbox") return null;
  if (typeof r.token !== "string") return null;
  if (r.platform === "ios") {
    if (!/^[0-9a-f]{32,400}$/i.test(r.token) || r.token.length % 2) return null;
    return { platform: r.platform, appId: r.appId, environment: r.environment, token: r.token.toLowerCase() };
  }
  if (r.environment !== "production" || !/^[A-Za-z0-9:_-]{16,4096}$/.test(r.token)) return null;
  return { platform: r.platform, appId: r.appId, environment: r.environment, token: r.token };
}
export function nativeNotificationData(): Record<string, string> {
  return { sklubotNative: "1", destination: "notifications" };
}
export const isNativeNotification = (data: unknown): boolean => !!data && typeof data === "object" &&
  (data as { sklubotNative?: unknown }).sklubotNative === "1";
