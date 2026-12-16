import { q } from "../db.js";
import { signPage, verifySigned } from "../pagefiles.js";
import { pagesOrigin } from "../pagesorigin.js";
import type { PageRecord } from "../store.js";

/** Only this version. Same signing key, expiry, link inventory and owner revocation as ordinary
 * previews, with a second check against a live per-member permission for every asset request. */
export function artifactPreview(page: PageRecord, id: number, nonce?: string) {
  const subject = `version:${page.token}:${id}`;
  const signed = nonce
    ? `g.${nonce}.${signPage(subject + ":" + nonce, undefined, page.userId)}`
    : signPage(subject, undefined, page.userId);
  return `${pagesOrigin()}/p/${page.token}/v/${id}/${signed}/`;
}

export function verifiedPreview(page: PageRecord, id: string, sig: string) {
  const subject = `version:${page.token}:${id}`;
  if (!sig.startsWith("g.")) return verifySigned(subject, sig);
  const parts = /^g\.([a-zA-Z0-9_-]{24})\.(\d{9,11}\.[a-zA-Z0-9_-]{32})$/.exec(sig);
  if (!parts || !verifySigned(subject + ":" + parts[1], parts[2])) return false;
  return !!q.get("SELECT 1 FROM artifact_grants WHERE page=? AND owner=? AND nonce=?", page.token, page.userId, parts[1]);
}
