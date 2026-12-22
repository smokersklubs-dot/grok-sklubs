import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * Which terms of service an account accepted. The sign-up lines of the account's activity and of the administration log
 * (hosted.ts accountCreated) carry the version, the language and the SHA-256 of the very page served at that moment, the
 * publisher's details of the Settings included; each text accepted is kept once in DATA_DIR/terms. Accounts created
 * before have no version: nothing is made up for them.
 *
 * TERMS_VERSION: the date of the wording published (hostedpages.ts termsPage). To change with it.
 */
export const TERMS_VERSION = "2026-12-21";

let render: ((loc: "fr" | "en") => string) | null = null;
/** hostedroutes.ts gives the function its /cgu and /terms pages are served with. */
export const setTermsText = (fn: (loc: "fr" | "en") => string) => { render = fn; };

/** « version 2026-12-21, fr, sha256 … »: the text a person signing up in this language was shown. */
export function acceptedTerms(locale: string): string {
  if (!render) return `version ${TERMS_VERSION}`;
  const loc = (["fr", "en"] as const).find((l) => l === locale) ?? "en"; // the pages exist in these two languages (hostedroutes.ts publicLinks)
  const text = render(loc);
  const sha = createHash("sha256").update(text).digest("hex");
  try {
    const dir = path.join(config.dataDir, "terms");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${TERMS_VERSION}-${loc}-${sha.slice(0, 16)}.html`), text, { flag: "wx" });
  } catch (err) { if ((err as NodeJS.ErrnoException).code !== "EEXIST") console.error("[terms]", (err as Error).message); }
  return `version ${TERMS_VERSION}, ${loc}, sha256 ${sha}`;
}
