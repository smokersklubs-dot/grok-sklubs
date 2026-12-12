const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// Only portable shared modules are needed by the native runtime: the clientshared helpers and
// companions.ts (plain data, no imports — the mobile Character maps old looks through companionFor).
// The native runtime also imports the canonical, pure companion catalogue at server/src/companions.ts.
// Without server/src here, Metro cannot resolve "../../../server/src/companions" and the Android
// bundle fails in createBundleReleaseJsAndAssets.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, "../server/src")];
module.exports = config;
