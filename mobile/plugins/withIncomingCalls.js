/**
 * Bots ringing the owner in the app (server voice/appcall.ts, modules/sklubot-voice IncomingCall.kt).
 *
 * USE_FULL_SCREEN_INTENT lets the incoming call cover the lock screen. Since Android 14 Google Play grants it by default
 * only to apps whose core function is calling or alarms, and apps that declare it fill in a declaration in the Play
 * Console (App content → Full-screen intent): https://support.google.com/googleplay/android-developer/answer/13392821 and
 * https://developer.android.com/about/versions/14/behavior-changes-14#fgs-fsi . Sklubot is a bot-team app first, so:
 * - « complet » build (installed from a file, not on Play): declared;
 * - store build: NOT declared, unless SKLUBOT_FULL_SCREEN_CALLS=1 (only after the owner filed the Play declaration and
 *   accepts that Play may refuse it). Without it the call is a heads-up notification on the « calls » channel, which needs
 *   no special permission. The Kotlin code checks the permission at run time either way.
 */
const { withAndroidManifest } = require("expo/config-plugins");

const PERM = "android.permission.USE_FULL_SCREEN_INTENT";

module.exports = function withIncomingCalls(config, { fullScreen }) {
  return withAndroidManifest(config, (cfg) => {
    const m = cfg.modResults.manifest;
    m["uses-permission"] = (m["uses-permission"] ?? []).filter((p) => p.$["android:name"] !== PERM);
    if (fullScreen) m["uses-permission"].push({ $: { "android:name": PERM } });
    return cfg;
  });
};
