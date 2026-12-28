import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The credits the licences of the voices and speech models ask for: in THIRD_PARTY_NOTICES.md, in the production image,
// and readable from the service itself at /licences (linked from the public pages' footer).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-licences-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
const { site } = await import("../src/routes.js");
const root = path.join(import.meta.dirname, "..", "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

test("the notices credit every voice and speech model shipped with the service", () => {
  const notices = read("THIRD_PARTY_NOTICES.md");
  const shipped = /^ARG PIPER_VOICES="([^"]+)"/m.exec(read("docker/piper/Dockerfile"))![1].split(" ");
  assert.ok(shipped.length >= 4, shipped.join());
  for (const name of [...shipped, "SIWIS", "UPMC", "VCTK", "Multilingual LibriSpeech", "Kokoro-82M", "whisper.cpp", "Pocket TTS", "Kyutai"]) assert.ok(notices.includes(name), name);
  for (const licence of ["CC BY 4.0", "CC BY-SA 4.0"]) assert.ok(notices.includes(licence), licence);
});

/** What a browser shows for an escaped text (the only entities the service writes). */
const unescaped = (html: string) => html.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]!);

test("the notices go into the production image and are served word for word, in the public pages' look", async () => {
  assert.match(read("Dockerfile.production"), /^COPY .*\bTHIRD_PARTY_NOTICES\.md\b/m);
  assert.ok(read(".dockerignore").split("\n").includes("!THIRD_PARTY_NOTICES.md"), "*.md is left out of the build context");
  for (const [p, lang, intro] of [["/licences", "fr", /Voici leurs licences/], ["/licenses", "en", /Here are their licences/]] as const) {
    const res = await site.request(p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
    const html = await res.text();
    const text = /<pre class="notices" lang="en">\n([^<]*)<\/pre>/.exec(html);
    assert.ok(text, `${p}: one block, with nothing of the text read as HTML`);
    assert.equal(unescaped(text[1]!), read("THIRD_PARTY_NOTICES.md"), "not a word changed");
    assert.match(html, new RegExp(`<html lang="${lang}"`));
    assert.match(html.slice(0, text.index), intro, "a sentence in the visitor's language first");
    assert.match(html, /<meta name="viewport" content="width=device-width/, "readable on a phone");
    assert.match(html, /\.notices\{[^}]*white-space:pre-wrap;overflow-wrap:anywhere/, "long lines wrap");
    // The proxy must not rewrite the text (Cloudflare hides e-mail addresses behind a script), and no script runs.
    assert.match(res.headers.get("cache-control") ?? "", /no-transform/);
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  }
});

test("outside hosted mode, the page only links to pages that exist", async () => {
  const html = await (await site.request("/licences")).text();
  const links = [...html.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]!);
  assert.ok(links.includes("/confidentialite") && links.includes("/licenses"), links.join());
  // These public pages are served in both modes (hosted-off.test.ts); verify actual reachable links.
  for (const publicPage of ["/tarifs", "/cgu", "/mentions-legales", "/confidentialite", "/licenses"]) {
    assert.ok(links.includes(publicPage), `${publicPage}: present in the footer`);
    const response = await site.request(publicPage);
    assert.equal(response.status, 200, publicPage);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/, publicPage);
  }
});
