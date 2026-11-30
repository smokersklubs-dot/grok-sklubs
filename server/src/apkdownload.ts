import type { MiddlewareHandler } from "hono";
import { appDownloads, releasedDesktopFiles, type ReleasedFile } from "./relay.js";

/**
 * /download/sklubot.apk (D-09, docs/release/RECETTE.md). That file is the older « appli web Android » (android/, a
 * WebView without dictation or voice calls). The links to it (README, settings, older docs and phones) keep working:
 * as soon as a GitHub release carries the native app (mobile/, sklubot-complet-<version>.apk, the one the CI tests),
 * the same choice as the download page (appDownloads), this answers a 302 to it; until then the old file is served
 * as before, and /telecharger labels it as the older app (AppDownloads android.legacy).
 */
export function apkRedirect(dir?: string, released: () => ReleasedFile[] = releasedDesktopFiles): MiddlewareHandler {
  return async (c, next) => {
    const android = appDownloads(dir, released()).android;
    if (android && !android.legacy) return c.redirect(android.url, 302);
    await next();
  };
}
