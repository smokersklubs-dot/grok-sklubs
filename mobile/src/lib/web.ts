/** Opening the server's website from the app, with the store purchase rule applied (src/lib/storeRules.ts). */
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { purchaseUiAllowed, webUrl, type BuildExtra } from "./storeRules";

/** Prices and buy buttons may show in this build (never in an App Store / Google Play build). */
export const PURCHASE_UI = purchaseUiAllowed(Constants.expoConfig?.extra as BuildExtra | undefined, Platform.OS);

export const openWeb = (origin: string, path = "/") => WebBrowser.openBrowserAsync(webUrl(origin, path, PURCHASE_UI));
