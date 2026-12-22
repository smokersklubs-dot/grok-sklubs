import { createHmac } from "node:crypto";
import { config } from "./config.js";
import { q } from "./db.js";

/**
 * The address of an account the operator had suspended, once that account is deleted: a fingerprint of it (HMAC-SHA-256,
 * key derived from SESSION_SECRET) is kept 12 months, so that the same address does not open a new account meanwhile
 * (hosted.ts signupChoice). An operator's plan invitation still lets its addressee in. The address itself is not kept
 * here, nor anything that says whose it was. Told in the privacy policy (privacyhosted.ts) and on the deletion page.
 */
export const HELD_ADDRESS_MS = 366 * 86_400_000;
q.run("CREATE TABLE IF NOT EXISTS held_addresses (fingerprint TEXT PRIMARY KEY, kept_until INTEGER NOT NULL)");

/** The same mailbox written another way (capitals, a « +tag ») has the same fingerprint. */
function fingerprint(email: string): string {
  const e = email.trim().toLowerCase(), at = e.lastIndexOf("@");
  return createHmac("sha256", createHmac("sha256", config.sessionSecret || "dev").update("sklubot held address v1").digest()).update(`${e.slice(0, at).replace(/\+.*$/, "")}${e.slice(at)}`).digest("base64url");
}
export const sweepHeldAddresses = (at = Date.now()) => q.run("DELETE FROM held_addresses WHERE kept_until <= ?", at);
export function keepHeldAddress(email: string, at = Date.now()) {
  sweepHeldAddresses(at);
  q.run("INSERT INTO held_addresses (fingerprint, kept_until) VALUES (?, ?) ON CONFLICT(fingerprint) DO UPDATE SET kept_until = excluded.kept_until", fingerprint(email), at + HELD_ADDRESS_MS);
}
export const addressHeld = (email: string, at = Date.now()) => !!q.get("SELECT 1 FROM held_addresses WHERE fingerprint = ? AND kept_until > ?", fingerprint(email), at);
