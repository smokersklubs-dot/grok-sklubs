import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Hosted mode: what is saved in a bot's files from the app follows the plan's storage like every other write
// (botfileops.ts), and the copies kept outside the library (keptcopies.ts: earlier versions, renders of a creation)
// never take more room than the plan's storage.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-copies-"));
process.env.DATA_DIR = root;
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", HOSTED_MODE: "1", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", DEFAULT_MODEL: "demo:demo",
});
const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const { users, bots } = await import("../src/store.js");
const { createSession } = await import("../src/auth.js");
const { writeZip } = await import("../src/zipwrite.js");
const hosted = await import("../src/hosted.js");
const { creations, recordRender } = await import("../src/agent/creations.js");

const operator = users.create("operator@example.test", "Operator", "x", "fr");
const customer = users.create("customer@example.test", "Client", "x", "fr");
hosted.plans.save({ storageGb: 0.02 }, operator.id, "free"); // 20 MB
hosted.subscriptions.start(customer.id, "free");
const [his, mine] = [customer, operator].map((u) => bots.create(u.id, { name: "Archives", primary: true }));
const cookie = Object.fromEntries([operator, customer].map((u) => [u.id, `sklubot_session=${createSession(u.id).token}`]));
const call = async (bot: { id: string; userId: string }, method: string, url: string, body: unknown) => {
  const r = await api.request(`/bots/${bot.id}/files/${url}`, { method, headers: { "content-type": "application/json", cookie: cookie[bot.userId] }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) as any };
};
const lib = (bot: { id: string }, rel: string) => path.join(config.workspaceDir, bot.id, rel);
const put = (bot: { id: string }, rel: string, bytes: number) => { mkdirSync(path.dirname(lib(bot, rel)), { recursive: true }); writeFileSync(lib(bot, rel), Buffer.alloc(bytes, 7)); };
const size = (dir: string): number => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : statSync(path.join(dir, e.name)).size), 0) : 0);
const MB = 1e6;

test("versions of deleted files: an account's copies stay within its plan's storage, the latest is always kept", async () => {
  for (const bot of [his, mine]) for (let i = 0; i < 15; i++) {
    put(bot, `gros-${i}.bin`, 3 * MB);
    assert.equal((await call(bot, "POST", "delete", { path: `gros-${i}.bin`, confirm: true })).status, 200, "deleting always works");
  }
  const kept = size(path.join(root, "file-versions", his.id));
  assert.ok(kept <= 20 * MB, `${kept / MB} MB kept for a plan of 20 MB`);
  assert.ok(kept >= 12 * MB, "only what is past it goes");
  const versions = async (bot: typeof his, i: number) => (await (await api.request(`/bots/${bot.id}/files/versions?path=gros-${i}.bin`, { headers: { cookie: cookie[bot.userId] } })).json() as any).versions;
  assert.equal((await versions(his, 0)).length, 0, "the oldest first");
  const [last] = await versions(his, 14);
  assert.equal((await call(his, "POST", "versions/restore", { path: "gros-14.bin", id: last.id })).status, 200);
  assert.equal(statSync(lib(his, "gros-14.bin")).size, 3 * MB);
  assert.equal(size(path.join(root, "file-versions", mine.id)) >= 45 * MB, true, "no limit for an operator or a self-hosted server");
  rmSync(lib(his, "gros-14.bin"));
});

test("renders of a creation share the same room; one whose copy is gone says so", () => {
  let id = "";
  for (let i = 0; i < 15; i++) {
    put(his, "rendu.png", 3 * MB + i);
    const r = recordRender(his, { title: "Affiche", stage: "build", path: "rendu.png" });
    assert.ok(!("error" in r)); id = r.creation.id;
  }
  assert.ok(size(path.join(root, "file-versions", his.id)) + size(path.join(root, "creations", his.id)) <= 20 * MB);
  const all = creations.renders(id);
  assert.equal(all.length, 15, "every render stays in the list");
  assert.equal(all[0].copy, null);
  assert.ok(existsSync(creations.copyPath(his.id, all[14])!));
  for (const r of all) { const p = creations.copyPath(his.id, r); if (p) assert.ok(existsSync(p)); }
  rmSync(lib(his, "rendu.png"));
});

test("a saved text, a restored version and an extracted archive follow the plan's storage", async () => {
  put(his, "plein.bin", 19 * MB);
  const zip = writeZip([{ name: "a.txt", data: Buffer.alloc(4 * MB, 65) }]);
  assert.ok(zip.length < 100_000);
  writeFileSync(lib(his, "petit.zip"), zip);
  hosted.storageBytes(customer.id, true); // both put there by the test, not through the server
  const refused = await call(his, "POST", "extract", { path: "petit.zip", confirm: true });
  assert.equal(refused.json?.limit, "storage", JSON.stringify(refused));
  assert.deepEqual(readdirSync(path.dirname(lib(his, "x"))).sort(), ["petit.zip", "plein.bin"], "nothing half-written is left");
  let last = 200;
  for (let i = 0; i < 4; i++) last = (await call(his, "PUT", "text", { path: `note-${i}.txt`, text: "a".repeat(500_000) })).status;
  assert.equal(last, 403);
  assert.ok(size(lib(his, "")) <= 20 * MB);
  // Making a file smaller is always possible, and so is everything once there is room.
  const open = await (await api.request(`/bots/${his.id}/files/text?path=note-0.txt`, { headers: { cookie: cookie[customer.id] } })).json() as any;
  assert.equal((await call(his, "PUT", "text", { path: "note-0.txt", text: "court", base: open.version })).status, 200);
  assert.equal(readFileSync(lib(his, "note-0.txt"), "utf8"), "court");
  rmSync(lib(his, "plein.bin"));
  hosted.storageBytes(customer.id, true);
  assert.equal((await call(his, "POST", "extract", { path: "petit.zip", confirm: true })).status, 200);
});

test.after(() => rmSync(root, { recursive: true, force: true }));
