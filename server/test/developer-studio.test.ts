import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";

// Developer Studio (docs/cleanroom/16-bolt-developer-studio.md DV08, DV10): the owner's status of the studio's tools,
// with the reason of anything off, and one library folder exported as a ZIP. Fictitious data only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-devstudio-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
delete process.env.SKLUBOT_NATIVE_TERMINAL;

const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const studio = await import("../src/developerstudio.js");

let jar = "";
async function call(method: string, url: string, cookie?: string) {
  const res = await api.request(url, { method, headers: { cookie: cookie ?? jar } });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  return res;
}
async function signup(email: string, cookie?: string) {
  const res = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json", cookie: cookie ?? "" }, body: JSON.stringify({ email, name: "Demo", password: "motdepasse1" }) });
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

/** The names and contents of a ZIP written by zipwrite.ts (local headers only; stored or deflate). */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8), size = buf.readUInt32LE(at + 18), nameLen = buf.readUInt16LE(at + 26), extra = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString("utf8");
    const body = buf.subarray(at + 30 + nameLen + extra, at + 30 + nameLen + extra + size);
    out.set(name, (method === 8 ? inflateRawSync(body) : body).toString("utf8"));
    at += 30 + nameLen + extra + size;
  }
  return out;
}

let bot = "", other = "", root = "";
const lib = (rel: string) => path.join(root, rel);

test("setup: an owner with a demo project, and another account", async () => {
  jar = await signup("dev-owner@example.test");
  const res = await api.request("/bots", { method: "POST", headers: { "content-type": "application/json", cookie: jar }, body: JSON.stringify({ name: "Demo Dev" }) });
  bot = ((await res.json()) as any).bot.id;
  other = await signup("dev-other@example.test");
  root = path.join(config.workspaceDir, bot);
  mkdirSync(lib("demo-site/assets"), { recursive: true });
  mkdirSync(lib("demo-site/node_modules/pkg"), { recursive: true });
  mkdirSync(lib("demo-site/.git"), { recursive: true });
  writeFileSync(lib("demo-site/index.html"), "<!doctype html><h1>Boutique fictive</h1>");
  writeFileSync(lib("demo-site/assets/app.js"), "console.log('demo');");
  writeFileSync(lib("demo-site/.gitignore"), "node_modules\n");
  writeFileSync(lib("demo-site/.env"), "API_KEY=not-a-real-key");
  writeFileSync(lib("demo-site/node_modules/pkg/index.js"), "x");
  writeFileSync(lib("demo-site/.git/config"), "[core]");
  writeFileSync(lib("notes.md"), "# Notes\n");
});

test("status: tools on and off with a reason, never a bare « unavailable »; owner only", async () => {
  const r = await call("GET", `/bots/${bot}/developer`);
  assert.equal(r.status, 200);
  const s = await r.json() as any;
  assert.equal(s.terminal.on, false);
  assert.equal(s.terminal.off, "setting", "the opt-in terminal is off and says why");
  assert.deepEqual(s.livePreview, { on: false, off: "origin" });
  assert.equal(s.computer, "none", "no computer started in this test: the studio still offers files and export");
  assert.equal(s.runningJobs, 0);
  assert.equal(s.sshComputers, 0);
  assert.equal(s.export.maxFiles, studio.EXPORT_LIMITS.maxFiles);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await call("GET", `/bots/${bot}/developer`, other)).status, 404, "another account sees no such bot");
  assert.equal((await call("GET", `/bots/not-a-bot/developer`)).status, 404);
});

test("export: a folder as a ZIP, without .git, node_modules or hidden secrets", async () => {
  const r = await call("GET", `/bots/${bot}/developer/export?path=demo-site`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/zip");
  assert.match(r.headers.get("content-disposition") ?? "", /filename="demo-site\.zip"/);
  const files = unzip(Buffer.from(await r.arrayBuffer()));
  assert.deepEqual([...files.keys()].sort(), [".gitignore", "assets/app.js", "index.html"]);
  assert.equal(files.get("index.html"), "<!doctype html><h1>Boutique fictive</h1>");
  const all = unzip(Buffer.from(await (await call("GET", `/bots/${bot}/developer/export`)).arrayBuffer()));
  assert.ok(all.has("notes.md") && all.has("demo-site/index.html"), "an empty path is the whole library");
});

test("export refuses: another account, outside the library, a link, a missing folder, past a bound", { skip: process.platform === "win32" ? "Windows host: symbolic links need Developer Mode" : false }, async () => {
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=demo-site`, other)).status, 404);
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=../`)).status, 400);
  symlinkSync("/etc", lib("link"));
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=link`)).status, 400, "never through a link");
  symlinkSync("/etc/hostname", lib("demo-site/leak.txt"));
  const files = unzip(Buffer.from(await (await call("GET", `/bots/${bot}/developer/export?path=demo-site`)).arrayBuffer()));
  assert.ok(!files.has("leak.txt"), "a link inside the folder is left out");
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=nothing-here`)).status, 404);
  assert.equal((await call("GET", `/bots/${bot}/developer/export?path=notes.md`)).status, 404, "a file is not a folder");
  const keep = studio.EXPORT_LIMITS.maxFiles;
  studio.EXPORT_LIMITS.maxFiles = 1;
  try {
    const r = await call("GET", `/bots/${bot}/developer/export?path=demo-site`);
    assert.equal(r.status, 413);
    assert.equal(((await r.json()) as any).code, "too_many", "refused whole, never a partial archive");
  } finally { studio.EXPORT_LIMITS.maxFiles = keep; }
});

test("terminal native routes are mounted after auth and are private even when disabled", async () => {
  const base = "/bots/" + bot + "/terminals";
  assert.equal((await api.request(base)).status,401);
  const own = await call("GET",base);
  assert.equal(own.status,200);
  assert.match(own.headers.get("cache-control") ?? "",/no-store/);
  assert.deepEqual(await own.json(),{enabled:false,online:false,sessions:[],off:"setting"});
  assert.equal((await call("GET",base,other)).status,404);
  assert.equal((await call("POST",base,other)).status,404);
  assert.equal((await call("GET",base+"/pty-"+"a".repeat(32),other)).status,404);
  assert.equal((await call("DELETE",base+"/pty-"+"a".repeat(32),other)).status,404);
  assert.equal((await call("POST",base+"/pty-"+"a".repeat(32)+"/input",other)).status,404);
  const profiles = "/bots/"+bot+"/terminal-ssh-profiles";
  assert.deepEqual(await (await call("GET",profiles)).json(),{profiles:[]});
  assert.equal((await call("GET",profiles,other)).status,404);
  assert.equal((await call("POST",base)).status,404);
  assert.equal((await call("POST",base+"/ssh",other)).status,404);
  assert.equal((await call("POST",base+"/launch",other)).status,404);
  assert.equal((await call("GET",`/bots/${bot}/jobs/j0123456789/output`,other)).status,404);
  assert.equal((await call("GET",`/bots/${bot}/jobs/j0123456789/output`)).status,404);
});
