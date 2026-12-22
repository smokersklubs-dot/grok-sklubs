/**
 * Audit 3 and 5: errors sent back by the API in the reader's language. A refusal is written in English in the code
 * (`fail(400, "…")`, about 260 of them); the English wording is the key of the server dictionaries (i18n.ts, lang/), so
 * every refusal that has a translation is sent translated, with no change at the call site. A refusal without one stays
 * in English (never a raw key). A computer that cannot start because the server's disk is full (computerguard.ts) gets
 * its own clear message instead of the generic « Something went wrong », and so does anything that could not be written
 * because the disk is full (the database, a file: sqltx.ts isDiskFull).
 */
import type { Context } from "hono";
import { ComputerDiskFullError } from "./computerguard.js";
import { pickLocale, tr, trPlain } from "./i18n.js";
import type { Locale } from "./shared.js";
import { isDiskFull } from "./sqltx.js";

/** The caller's language: their account's, else their browser's (Accept-Language). */
export const callerLocale = (c: Context): Locale => (c.get("user") as { locale?: Locale } | undefined)?.locale ?? pickLocale(undefined, c.req.header("accept-language"));

/** An API refusal's text in the caller's language. */
export const refusalText = (c: Context, english: string): string => trPlain(callerLocale(c), english);

export const DISK_FULL_API = "The server's disk is almost full ({free} MB free; a computer needs at least {min} MB), so the bot's computer cannot start. Nothing is lost. Free some space on the server (Surveillance shows what takes room), then try again.";

export const SERVER_FULL_API = "The server has no space left, so this could not be saved. What was already saved is kept. Free some space on the server (Surveillance shows what takes room), then try again.";

/** The answer for an error that has its own wording here, or null. */
export function knownErrorResponse(c: Context, err: unknown): Response | null {
  if (err instanceof ComputerDiskFullError) return c.json({ error: tr(callerLocale(c), DISK_FULL_API, { free: err.freeMb, min: err.minMb }), code: "disk_full" }, 507);
  if (isDiskFull(err)) { console.error("[api] the server's disk is full:", (err as Error).message); return c.json({ error: tr(callerLocale(c), SERVER_FULL_API), code: "disk_full" }, 507); }
  return null;
}

export const serverErrorText = (c: Context) => tr(callerLocale(c), "Something went wrong on the server.");
