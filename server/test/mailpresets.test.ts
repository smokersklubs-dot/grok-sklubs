import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mailpresets-"));

// Platform item 3: mail provider presets (IMAP/SMTP), each from its provider's official help page.
const { MAIL_PRESETS, presetFor } = await import("../src/clientshared/mailpresets.js");

test("every preset has IMAP 993 over TLS, a SMTP host and port, and an official https help page", () => {
  assert.ok(MAIL_PRESETS.length >= 8);
  for (const p of MAIL_PRESETS) {
    assert.match(p.imap.host, /^[a-z0-9.-]+\.[a-z]{2,}$/, p.id);
    assert.equal(p.imap.port, 993, p.id);
    assert.ok([465, 587].includes(p.smtp.port), p.id);
    assert.equal(p.smtp.tlsMode, p.smtp.port === 465 ? "tls" : "starttls", p.id);
    assert.match(p.doc, /^https:\/\//, p.id);
    assert.ok(p.domains.length > 0, p.id);
  }
  assert.equal(new Set(MAIL_PRESETS.map((p) => p.id)).size, MAIL_PRESETS.length);
});

test("the address picks the preset; unknown domains pick none", () => {
  assert.equal(presetFor("lea@gmail.com")?.imap.host, "imap.gmail.com");
  assert.equal(presetFor("Lea@Hotmail.FR")?.smtp.host, "smtp-mail.outlook.com");
  assert.equal(presetFor("a@icloud.com")?.appPassword, true);
  assert.equal(presetFor("a@free.fr")?.imap.host, "imap.free.fr");
  assert.equal(presetFor("a@example.org"), null);
  assert.equal(presetFor("not-an-address"), null);
});
