import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";

/**
 * ART-14 (fictitious data): the downloads of a creation (one-file standalone copy, index.html of the tar/zip export)
 * carry the offline runtime, so window.sklubot keeps working once exported; they never carry a saved value, entry,
 * page token, bot or account id, or the server's address. Other pages and the A4 sheet stay unchanged.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art14-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { initComputer } = await import("../src/computer.js");
const { standaloneAppId, withStandaloneRuntime } = await import("../src/artifacts/standalone-runtime.js");
const { artifactGuidance } = await import("../src/artifacts/sdk.js");
await initComputer();

async function call(cookie: string, url: string, method = "GET", data?: unknown) {
  const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: r.status, text: await r.text() };
}
async function raw(cookie: string, url: string) {
  const r = await api.request(url, { headers: { cookie, origin, host: "bots.example.test" } });
  return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
}
/** index.html of a zip made by zipwrite.ts (stored or deflated). */
function zipIndex(zip: Buffer) {
  for (let at = 0; at + 30 < zip.length;) {
    if (zip.readUInt32LE(at) !== 0x04034b50) break;
    const method = zip.readUInt16LE(at + 8), size = zip.readUInt32LE(at + 18);
    const nameLen = zip.readUInt16LE(at + 26), extra = zip.readUInt16LE(at + 28);
    const name = zip.subarray(at + 30, at + 30 + nameLen).toString();
    const body = zip.subarray(at + 30 + nameLen + extra, at + 30 + nameLen + extra + size);
    if (name === "index.html") return (method === 8 ? inflateRawSync(body) : body).toString();
    at += 30 + nameLen + extra + size;
  }
  throw new Error("no index.html");
}

test("ART-14: exported creations carry the offline runtime and code only", async () => {
  const user = users.create("owner14@example.test", "Owner", "unused-test-hash", "fr");
  const bot = bots.create(user.id, { name: "Devis" });
  const cookie = `${SESSION_COOKIE}=${createSession(user.id).token}`;
  const ctx = { user, bot };
  const html = "<!doctype html><html><body><h1>Carnet de devis</h1><script src=\"app.js\"></script></body></html>";
  const made = publishPage({ name: "artifact-carnet", title: "Carnet (fictif)", html, visibility: "private", files: [{ path: "app.js", content: "window.sklubot && window.sklubot.records('quotes')" }] }, ctx, true);
  assert.ok(!made.isError, made.content);
  const page = pages.forPath(bot.id, "artifacts/artifact-carnet.html", origin)!;
  const root = `/pages/${page.token}`;
  // Saved on the server (fictitious): must never reach a download.
  assert.equal((await call(cookie, `${root}/data/personal`, "PUT", { value: { note: "Client Gamma secret-note" }, revision: 0 })).status, 200);
  assert.equal((await call(cookie, `${root}/records/personal/quotes`, "POST", { id: "q1", value: { client: "Client Delta (fictif)", total: 4321 } })).status, 201);

  const appId = standaloneAppId(bot.id, page.path);
  assert.match(appId, /^[a-p]{16}$/);
  assert.equal(standaloneAppId(bot.id, page.path), appId, "stable from one export to the next");
  assert.notEqual(standaloneAppId(bot.id, "artifacts/other.html"), appId, "two creations never share storage");

  const standalone = await call(cookie, `${root}/standalone`);
  const tar = await call(cookie, `${root}/export`);
  const zip = await raw(cookie, `${root}/export?format=zip`);
  assert.equal(standalone.status, 200); assert.equal(tar.status, 200); assert.equal(zip.status, 200);
  const outputs = { standalone: standalone.text, tar: tar.text, zip: zipIndex(zip.buf) };
  for (const [kind, out] of Object.entries(outputs)) {
    assert.equal(out.match(/data-sklubot-standalone/g)?.length, 1, `${kind}: one runtime`);
    assert.ok(out.includes(JSON.stringify(appId)), `${kind}: namespaced by the app id`);
    assert.match(out, /Carnet de devis/, `${kind}: the code is there`);
    for (const value of [page.token, bot.id, user.id, origin, "bots.example.test", "/api/", "Client Gamma", "secret-note", "Client Delta", "4321", SESSION_COOKIE])
      assert.ok(!out.includes(value), `${kind} carries no server value (${value})`);
  }
  assert.ok(outputs.standalone.indexOf("data-sklubot-standalone") < outputs.standalone.indexOf("window.sklubot && window.sklubot.records"), "runtime runs before the app's own (inlined) script");
  assert.ok(outputs.standalone.startsWith("<!doctype html><script data-sklubot-standalone>"), "standards mode kept");

  // Served previews and the A4 sheet keep their current behaviour (the workshop keeps the real SDK).
  const a4 = await call(cookie, `${root}/a4`);
  assert.equal(a4.status, 200);
  assert.ok(!a4.text.includes("data-sklubot-standalone"));
  // A classic page (pages/…) is not an app: its copy is unchanged.
  const classic = publishPage({ name: "tarifs", title: "Tarifs", html: "<p>Prix</p>", visibility: "private" }, ctx);
  assert.ok(!classic.isError, classic.content);
  const plain = pages.forPath(bot.id, "pages/tarifs.html", origin)!;
  assert.equal((await call(cookie, `/pages/${plain.token}/standalone`)).text, "<p>Prix</p>");
  assert.equal((await call(cookie, `/pages/${plain.token}/export`)).text, "<p>Prix</p>");
  // Another account cannot download it.
  const other = users.create("other14@example.test", "Other", "unused-test-hash", "fr");
  const otherCookie = `${SESSION_COOKIE}=${createSession(other.id).token}`;
  assert.notEqual((await call(otherCookie, `${root}/standalone`)).status, 200);
});

test("ART-14: the runtime is added once, after the doctype, only with a valid app id; the model is told", () => {
  assert.equal(withStandaloneRuntime("<p>x</p>", "not-an-id"), "<p>x</p>");
  assert.equal(withStandaloneRuntime("<p>x</p>", "0123456789abcdef"), "<p>x</p>", "digits are never an id");
  const out = withStandaloneRuntime("<!DOCTYPE html>\n<p>x</p>", "abcdefghijklmnop");
  assert.match(out, /^<!DOCTYPE html><script data-sklubot-standalone>/);
  assert.ok(!/<\/script/i.test(out.slice(out.indexOf(">") + 1, out.lastIndexOf("</script>"))), "no early end of the script");
  assert.match(artifactGuidance, /keeps working offline/);
  assert.match(artifactGuidance, /exportData/);
});
