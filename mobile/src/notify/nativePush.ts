import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { ApiClient } from "../api/client";
import { ensurePermission } from "./index";
import { normalizeNativeRegistration, type NativePushRegistration, type NativePushStatus } from "../../../server/src/clientshared/nativePushContract";

type Target = Pick<NativePushRegistration,"platform"|"appId"|"environment">;
export const nativePushBuilt = (Platform.OS === "ios" && Constants.expoConfig?.extra?.nativePushIos === true) ||
  (Platform.OS === "android" && Constants.expoConfig?.extra?.nativePushAndroid === true);

async function target():Promise<Target> {
  const appId=Application.applicationId;
  if (!nativePushBuilt || !appId) throw new Error("Native push is not available in this build.");
  if (Platform.OS==="ios") {
    const env=await Application.getIosPushNotificationServiceEnvironmentAsync();
    if (env!=="development" && env!=="production") throw new Error("APNs needs a signed physical device.");
    return {platform:"ios",appId,environment:env==="development"?"sandbox":"production"};
  }
  if (Platform.OS==="android") return {platform:"android",appId,environment:"production"};
  throw new Error("Native push is not available.");
}
export async function getNativePushStatus(client:ApiClient):Promise<NativePushStatus> {
  const t=await target();
  return client.get<NativePushStatus>("/push/native?"+new URLSearchParams({platform:t.platform,appId:t.appId,environment:t.environment}).toString());
}
export async function setNativePushEnabled(client:ApiClient,enabled:boolean):Promise<NativePushStatus> {
  if (!client.hasSession) throw new Error("Sign in first.");
  const t=await target();
  if (!enabled) return client.request<NativePushStatus>("DELETE","/push/native",t);
  const state=await getNativePushStatus(client);
  if (!state.available) return state;
  if (await ensurePermission(true)!=="granted") throw new Error("Notifications are not permitted.");
  const token=await Notifications.getDevicePushTokenAsync();
  return submitToken(client,t,token,true);
}
async function submitToken(client:ApiClient,t:Target,token:Notifications.DevicePushToken,explicit:boolean) {
  if (!client.hasSession || token.type!==t.platform) throw new Error("Invalid native device token.");
  const registration=normalizeNativeRegistration({...t,token:token.data});
  if (!registration) throw new Error("Invalid native device token.");
  return client.post<NativePushStatus>("/push/native",{...registration,enable:explicit});
}
/** Refresh cannot resurrect a device removed/disabled by another client. Listener receives a token directly. */
export async function refreshNativePush(client:ApiClient,rotated?:Notifications.DevicePushToken):Promise<NativePushStatus> {
  const t=await target();
  const status=await getNativePushStatus(client);
  if (!status.available || !status.registered || !status.enabled) return status;
  if (await ensurePermission(false)!=="granted") return client.request<NativePushStatus>("DELETE","/push/native",t);
  return submitToken(client,t,rotated??await Notifications.getDevicePushTokenAsync(),false);
}
