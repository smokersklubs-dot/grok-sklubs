import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "studio-gallery-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, {
  DB_PATH: ":memory:", SESSION_SECRET: "studio-gallery-local-only-test-secret",
  NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0",
  PUBLIC_URL: "https://bots.example.test", HOSTED_MODE: "0",
});
const { api } = await import("../src/routes.js");
const { isInlineVideo, mimeOf } = await import("../src/computer.js");

test("only the server owner can stream the curated collection, with byte ranges", async () => {
  const root = join(dir, "studio-collection");
  mkdirSync(root);
  writeFileSync(join(root, "film.mp4"), "abcdef");
  writeFileSync(join(root, "other.mp4"), "private");
  writeFileSync(join(root, "catalog.json"), JSON.stringify({ title: "Test", films: [{ title: "Film", file: "film.mp4" }] }));
  const base = "/studio-collection";
  for (const path of [base, base + "/film.mp4"]) assert.equal((await api.request(path)).status, 401);
  const auth = await api.request("/auth/signup", { method: "POST",
    headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test" },
    body: JSON.stringify({ email: "studio@example.com", name: "Studio", password: "mot-de-passe-test", locale: "fr", acceptTerms: true }) });
  const cookie = auth.headers.get("set-cookie")!.split(";")[0];
  const read = (suffix: string, range = "") => api.request(base + suffix, { headers: { cookie, range } });
  assert.equal((await read("")).status, 200);
  assert.equal((await read("/other.mp4")).status, 404);
  assert.equal((await read("/film.mp4", "bytes=7-")).status, 416);
  const clip = await read("/film.mp4", "bytes=1-3");
  assert.equal(clip.status, 206);
  assert.equal(clip.headers.get("cache-control"), "private, no-store");
  assert.equal(await clip.text(), "bcd");
  assert.ok(isInlineVideo(mimeOf("rush.mov")));
  // The collection is the server owner's (the first account): another account of the same server sees none of it.
  const other = await api.request("/auth/signup", { method: "POST",
    headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test" },
    body: JSON.stringify({ email: "client@example.com", name: "Client", password: "mot-de-passe-test", locale: "fr", acceptTerms: true }) });
  const otherCookie = other.headers.get("set-cookie")!.split(";")[0];
  const list = await api.request(base, { headers: { cookie: otherCookie } });
  assert.equal(list.status, 200);
  assert.equal(await list.json(), null);
  assert.equal((await api.request(base + "/film.mp4", { headers: { cookie: otherCookie } })).status, 404);
});
