import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Account hardening (28/12/2026): a password chosen from now on needs 12 characters, must not be one of the
// usual ones and must not contain the account's e-mail name or the product name; a session token older than
// a day rotates, with a short grace for the old one. Existing shorter passwords still sign in (the policy
// is only checked when a password is set — routes.ts, accountmail.ts, googlelogin.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-pwpolicy-"));
process.env.SESSION_SECRET = "test-secret-for-password-policy";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo:demo";

const { createSession, hashPassword, passwordProblem, rotateSessionIfOld, SESSION_ROTATE_MS, userForToken } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { sha256, users } = await import("../src/store.js");

test("password policy: 12 characters at least, no common password, no e-mail or product name inside", () => {
  assert.match(passwordProblem("court-123") ?? "", /at least 12/);
  assert.match(passwordProblem("password1234") ?? "", /too common/);
  assert.match(passwordProblem("motdepasse12") ?? "", /too common/);
  assert.match(passwordProblem("aaaaaaaaaaaa") ?? "", /too common/);
  assert.match(passwordProblem("bernard-soleil-42", "bernard@example.fr") ?? "", /must not contain/);
  assert.match(passwordProblem("sklubot-soleil-42") ?? "", /must not contain/);
  assert.match(passwordProblem("Ollobu-soleil-42") ?? "", /must not contain/);
  assert.equal(passwordProblem("soleil-levant-42", "bernard@example.fr"), null);
  assert.equal(passwordProblem("correct horse battery staple"), null);
});

test("session rotation: a day-old token is replaced, the old one keeps a short grace, a fresh one stays", () => {
  const user = users.create("rotation@example.fr", "Rotation", hashPassword("soleil-levant-42"), "fr");
  const first = createSession(user.id);
  assert.equal(rotateSessionIfOld(first.token), null, "a fresh session does not rotate");
  // Backdate the session past the rotation age, as if it had been opened yesterday.
  q.run("UPDATE sessions SET created_at = ? WHERE token_hash = ?", Date.now() - SESSION_ROTATE_MS - 1000, sha256(first.token));
  const fresh = rotateSessionIfOld(first.token);
  assert.ok(fresh && fresh.token !== first.token, "a new token is issued");
  assert.equal(userForToken(fresh!.token)?.id, user.id, "the new token signs in");
  assert.equal(userForToken(first.token)?.id, user.id, "the old token still works during the grace");
  const row = q.get<{ expires_at: number }>("SELECT expires_at FROM sessions WHERE token_hash = ?", sha256(first.token));
  assert.ok(row && row.expires_at <= Date.now() + 3 * 60 * 1000, "the old token now expires within minutes, not 30 days");
  assert.equal(rotateSessionIfOld(fresh!.token), null, "the rotated session does not rotate again at once");
  assert.equal(rotateSessionIfOld("not-a-session"), null);
  assert.equal(rotateSessionIfOld(undefined), null);
});
