import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Someone who opens a link that no longer works has no account here: the answer is in the language of their browser.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-shared-language-"));
process.env.SESSION_SECRET = "shared-language-test-secret-shared-language";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
process.env.WEB_SEARCH = "none";
delete process.env.PAGES_URL;

const { site } = await import("../src/routes.js");
const { LOCALES } = await import("../src/clientshared/locales.js");
const get = (url: string, lang?: string) => site.request(url, lang ? { headers: { "accept-language": lang } } : {});

const GONE = ["/p/thispagedoesnotexist", "/p/thispagedoesnotexist/", "/p/thispagedoesnotexist/s/nope/", "/l/nope"];

for (const url of GONE) test(`${url}: still a 404, said in the reader's language`, async () => {
  const said = new Map<string, string>();
  for (const l of LOCALES) {
    const r = await get(url, `${l},en;q=0.5`);
    assert.equal(r.status, 404);
    said.set(l, await r.text());
  }
  assert.equal(new Set(said.values()).size, LOCALES.length, [...said].map(([l, t]) => `${l}: ${t}`).join("\n"));
  assert.match(said.get("fr")!, /plus partagé|expiré/);
  const plain = await get(url);
  assert.equal(plain.status, 404);
  assert.equal(await plain.text(), said.get("en"), "no language asked: English, as before");
});
