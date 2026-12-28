import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/** Hosted mode: which text of the terms of service an account accepted — its version, its language, its fingerprint. */
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-terms-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.EMAIL_VERIFICATION = "0";
process.env.HOSTED_MODE = "1";
process.env.OPEN_SIGNUP = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api, site } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { hostedSettings } = await import("../src/hosted.js");

const signUp = async (email: string, locale: string) => {
  const res = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", origin: "https://bots.example.test", host: "bots.example.test" }, body: JSON.stringify({ email, password: "mot-de-passe-test", acceptTerms: true, locale }) });
  assert.equal(res.status, 200);
  return q.get<{ id: string }>("SELECT id FROM users WHERE email = ?", email)!.id;
};
const accepted = (id: string) => q.get<{ text: string }>("SELECT text FROM audit WHERE user_id = ? AND text LIKE '%terms of service accepted%'", id)?.text ?? "";
const page = async (p: string) => (await site.request(p)).text();
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("sign-up records the version and the fingerprint of the terms shown, and keeps that text", async () => {
  const owner = await signUp("owner@example.invalid", "fr");
  assert.equal(accepted(owner), "", "the owner writes the terms: nothing to accept");
  const fr = await signUp("claire@example.invalid", "fr"), en = await signUp("emma@example.invalid", "en");
  const cgu = await page("/cgu"), terms = await page("/terms");
  const { TERMS_VERSION } = await import("../src/termsversion.js");
  assert.match(TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(accepted(fr).includes(`version ${TERMS_VERSION}, fr, sha256 ${sha(cgu)}`), accepted(fr));
  assert.ok(accepted(en).includes(`version ${TERMS_VERSION}, en, sha256 ${sha(terms)}`), accepted(en));
  // The administration log has it too: that line outlives the account (by its id, without the address).
  assert.ok(q.get<{ detail: string }>("SELECT detail FROM admin_audit WHERE action = 'signup' AND target_id = ?", fr)!.detail.includes(sha(cgu)));

  // The publisher's details are part of the text: filling one in Settings gives another fingerprint.
  const s = hostedSettings.get();
  hostedSettings.save({ legal: { ...s.legal, company: "Éditeur Fictif SARL" } }, owner);
  const later = await signUp("lina@example.invalid", "fr");
  const changed = await page("/cgu");
  assert.notEqual(sha(changed), sha(cgu));
  assert.ok(accepted(later).includes(sha(changed)));

  // Each accepted text can be read again: one file per text, named by its version and fingerprint.
  const files = readdirSync(path.join(dir, "terms"));
  assert.deepEqual(files.sort(), [["fr", cgu], ["en", terms], ["fr", changed]].map(([loc, text]) => `${TERMS_VERSION}-${loc}-${sha(text).slice(0, 16)}.html`).sort());
  for (const f of files) assert.ok([cgu, terms, changed].includes(readFileSync(path.join(dir, "terms", f), "utf8")));
});

test("when the page shows its date, it is the recorded version", async () => {
  const { TERMS_VERSION } = await import("../src/termsversion.js");
  const shown = /(?:Version|Texte) du (\d{1,2} \p{L}+ \d{4})/u.exec(await page("/cgu"))?.[1];
  if (shown) assert.equal(shown, new Date(`${TERMS_VERSION}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
});
