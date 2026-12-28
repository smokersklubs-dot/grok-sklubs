import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The video studio autosaves (videostudio.ts, web/src/lib/studioAutosave.ts): every save still makes a version, but an
// autosaved draft replaces the previous draft, so autosaving never pushes the real versions out of the page's history.
// A named version replaces the draft too; a save without either (the bot's tools, an older editor) works as before.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-autosave-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots } = await import("../src/store.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { STUDIO_DRAFT } = await import("../src/videostudio.js");

let cookie = "", owner = "", ownerBot = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

test("autosaved drafts coalesce into one version; named versions stay; stale saves are refused", async () => {
  const user = (await call("POST", "/auth/signup", { email: "monteur@example.com", name: "Monteur", password: "mot-de-passe-test", locale: "fr", acceptTerms: true })).json.user.id;
  const bot = bots.list(user).find((x) => x.kind === "agent")!.id;
  owner = user; ownerBot = bot;
  const key = "0f1e2d3c-4b5a-4987-8765-43210fedcba9";
  const file = "artifacts/artifact-video-" + key + ".html";
  const story = { title: "Montage", aspect: "wide", audio: "", offset: 0, muted: false, scenes: [{ style: "draw", text: "Premier", seconds: 2, media: "" }] };
  const endpoint = "/bots/" + bot + "/video-studio";
  const created = await call("POST", endpoint, { key, story });
  assert.equal(created.status, 200, created.text);
  const notes = () => pageVersions.list(bot, file).map((v) => v.note);
  const saved = () => JSON.parse(pageFiles.get(bot, file, "studio.json")!).title;

  // Ten autosaves in a row: one draft on top of the first version, holding the latest montage.
  let version = created.json.version as number;
  for (let i = 1; i <= 10; i++) {
    const r = await call("POST", endpoint, { key, version, story: { ...story, title: "Brouillon " + i }, draft: true });
    assert.equal(r.status, 200, r.text);
    assert.notEqual(r.json.version, version, "each save hands back a new version to save on top of");
    version = r.json.version;
  }
  assert.deepEqual(notes(), [STUDIO_DRAFT, "published"]);
  assert.equal(saved(), "Brouillon 10");
  assert.equal(pageVersions.list(bot, file)[0].author, "owner");

  // A save on top of an older version is refused (another tab, or the bot, saved meanwhile): nothing is overwritten.
  assert.equal((await call("POST", endpoint, { key, version: created.json.version, story, draft: true })).status, 409);
  assert.equal(saved(), "Brouillon 10");

  // A named version replaces the draft; the next autosave starts a new draft above it, which coalesces again.
  const named = await call("POST", endpoint, { key, version, story: { ...story, title: "Avec musique" }, note: "  Avant   la musique " });
  assert.equal(named.status, 200, named.text);
  version = named.json.version;
  assert.deepEqual(notes(), ["Avant la musique", "published"]);
  for (const title of ["Après 1", "Après 2"]) {
    const r = await call("POST", endpoint, { key, version, story: { ...story, title }, draft: true });
    version = r.json.version;
  }
  assert.deepEqual(notes(), [STUDIO_DRAFT, "Avant la musique", "published"]);

  // A plain save (the bot's tools, an older editor) keeps every version, as before.
  const plain = await call("POST", endpoint, { key, version, story: { ...story, title: "Simple" } });
  assert.equal(plain.status, 200, plain.text);
  assert.deepEqual(notes(), ["published again", STUDIO_DRAFT, "Avant la musique", "published"]);
  assert.equal(saved(), "Simple");
});

test("a version is never dropped when it is the only one left", () => {
  const bot = ownerBot, file = "artifacts/lonely.html";
  pageVersions.record(owner, bot, file, "<p>seul</p>", STUDIO_DRAFT, "owner");
  const [only] = pageVersions.list(bot, file);
  assert.equal(pageVersions.drop(bot, file, only.id), false);
  assert.equal(pageVersions.list(bot, file).length, 1);
});
