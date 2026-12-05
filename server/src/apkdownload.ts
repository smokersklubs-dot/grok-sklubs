import type { MiddlewareHandler } from "hono";
import { appDownloads, releasedDesktopFiles, type ReleasedFile } from "./relay.js";

/** Keep the old URL pointed at the current, standard Android download or the web installation page. */
export function apkRedirect(dir?: string, released: () => ReleasedFile[] = releasedDesktopFiles): MiddlewareHandler {
  return (c) => c.redirect(appDownloads(dir, released()).android?.url ?? "/telecharger", 302);
}
