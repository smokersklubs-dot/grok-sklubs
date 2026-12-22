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

test("the notices go into the production image and are served as plain text", async () => {
  assert.match(read("Dockerfile.production"), /^COPY .*\bTHIRD_PARTY_NOTICES\.md\b/m);
  assert.ok(read(".dockerignore").split("\n").includes("!THIRD_PARTY_NOTICES.md"), "*.md is left out of the build context");
  for (const p of ["/licences", "/licenses"]) {
    const res = await site.request(p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get("content-type") ?? "", /^text\/plain/);
    assert.equal(await res.text(), read("THIRD_PARTY_NOTICES.md"));
  }
});
