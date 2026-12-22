import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 7: the bot's files in the app — edit a text file (save keeps the previous version), rename / move /
// new folder / delete (asks, and keeps a copy), extract a zip or tar with size and path guards.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-fileops-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";

const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const { writeZip } = await import("../src/zipwrite.js");
const { tarStream } = await import("../src/tarstream.js");
const ops = await import("../src/botfileops.js");

let jar = "";
async function call(method: string, url: string, body?: unknown, cookie?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookie ?? jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any, set };
}
let bot = "", other = "", root = "";
const lib = (rel: string) => path.join(root, rel);

test("setup", async () => {
  await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse1" });
  bot = (await call("POST", "/bots", { name: "Lea" })).json.bot.id;
  other = ((await call("POST", "/auth/signup", { email: "b@example.com", name: "B", password: "motdepasse1" }, "")).set ?? "").split(";")[0];
  ops.LIMITS.maxBytes = 1_000_000; // smaller for the test (200 MB in use)
  root = path.join(config.workspaceDir, bot);
  mkdirSync(root, { recursive: true });
  writeFileSync(lib("notes.md"), "# Notes\nun\n");
  writeFileSync(lib("photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
});

test("text editor: read, save with the version it was opened at, a previous version kept and restorable", async () => {
  const r = await call("GET", `/bots/${bot}/files/text?path=notes.md`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.text, "# Notes\nun\n");
  const saved = await call("PUT", `/bots/${bot}/files/text`, { path: "notes.md", text: "# Notes\ndeux\n", base: r.json.version });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(readFileSync(lib("notes.md"), "utf8"), "# Notes\ndeux\n");
  assert.equal((await call("PUT", `/bots/${bot}/files/text`, { path: "notes.md", text: "x", base: r.json.version })).status, 409, "changed since it was opened");
  const v = await call("GET", `/bots/${bot}/files/versions?path=notes.md`);
  assert.equal(v.json.versions.length, 1);
  assert.equal((await call("POST", `/bots/${bot}/files/versions/restore`, { path: "notes.md", id: v.json.versions[0].id })).status, 200);
  assert.equal(readFileSync(lib("notes.md"), "utf8"), "# Notes\nun\n");
  assert.equal((await call("GET", `/bots/${bot}/files/versions?path=notes.md`)).json.versions.length, 2, "the restore kept the text it replaced");
  assert.equal((await call("GET", `/bots/${bot}/files/text?path=photo.png`)).status, 415, "not a text file");
  assert.equal((await call("GET", `/bots/${bot}/files/text?path=notes.md`, undefined, other)).status, 404, "another account");
  assert.equal((await call("PUT", `/bots/${bot}/files/text`, { path: "../evil.md", text: "x" })).status, 400);
});

test("the oldest of the ten versions kept can be restored: it is not dropped to make room for the current text first", async () => {
  writeFileSync(lib("dix.md"), "v0");
  for (let i = 1; i <= 10; i++) {
    const { version } = (await call("GET", `/bots/${bot}/files/text?path=dix.md`)).json;
    assert.equal((await call("PUT", `/bots/${bot}/files/text`, { path: "dix.md", text: `v${i}`, base: version })).status, 200);
  }
  const { versions } = (await call("GET", `/bots/${bot}/files/versions?path=dix.md`)).json;
  assert.equal(versions.length, 10);
  assert.equal((await call("POST", `/bots/${bot}/files/versions/restore`, { path: "dix.md", id: versions[9].id })).status, 200);
  assert.equal(readFileSync(lib("dix.md"), "utf8"), "v0");
});

test("new folder, rename, move; never over an existing name, never outside the library, never through a link", { skip: process.platform === "win32" ? "Windows host: symbolic links need Developer Mode" : false }, async () => {
  assert.equal((await call("POST", `/bots/${bot}/files/folder`, { path: "docs" })).status, 200);
  assert.ok(existsSync(lib("docs")));
  assert.equal((await call("POST", `/bots/${bot}/files/folder`, { path: "docs" })).status, 409);
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "notes.md", to: "docs/notes.md" })).status, 200);
  assert.ok(existsSync(lib("docs/notes.md")) && !existsSync(lib("notes.md")));
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "docs/notes.md", to: "docs/carnet.md" })).status, 200, "rename");
  writeFileSync(lib("a.txt"), "a");
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "a.txt", to: "docs/carnet.md" })).status, 409, "the name is taken");
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "a.txt", to: "../a.txt" })).status, 400);
  symlinkSync("/etc", lib("link"));
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "a.txt", to: "link/a.txt" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot}/files/move`, { from: "docs", to: "docs/inner" })).status, 400, "a folder into itself");
});

// Deletes a file made by the test above: skipped with it.
test("delete asks (confirm) and keeps a copy of a file", { skip: process.platform === "win32" ? "Windows host: uses the files of the test above (symbolic links)" : false }, async () => {
  assert.equal((await call("POST", `/bots/${bot}/files/delete`, { path: "a.txt" })).status, 400, "no confirm");
  assert.equal((await call("POST", `/bots/${bot}/files/delete`, { path: "a.txt", confirm: true }, other)).status, 404);
  assert.equal((await call("POST", `/bots/${bot}/files/delete`, { path: "a.txt", confirm: true })).status, 200);
  assert.ok(!existsSync(lib("a.txt")));
  assert.equal((await call("GET", `/bots/${bot}/files/versions?path=a.txt`)).json.versions.length, 1, "a copy is kept");
});

test("extract a zip into a new folder next to it; zip-slip, links, too many files and bombs are refused with nothing written", async () => {
  writeFileSync(lib("pack.zip"), writeZip([{ name: "a/b.txt", data: "hello" }, { name: "c.txt", data: "world" }]));
  const r = await call("POST", `/bots/${bot}/files/extract`, { path: "pack.zip", confirm: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.folder, "pack");
  assert.equal(readFileSync(lib("pack/a/b.txt"), "utf8"), "hello");
  assert.equal((await call("POST", `/bots/${bot}/files/extract`, { path: "pack.zip", confirm: true })).json.folder, "pack (2)", "never over an existing folder");
  writeFileSync(lib("slip.zip"), writeZip([{ name: "ok.txt", data: "x" }, { name: "../../evil.txt", data: "x" }]));
  const slip = await call("POST", `/bots/${bot}/files/extract`, { path: "slip.zip", confirm: true });
  assert.equal(slip.status, 400);
  assert.ok(!existsSync(lib("slip")) && !existsSync(path.join(root, "..", "evil.txt")));
  writeFileSync(lib("bomb.zip"), writeZip([{ name: "zeros.bin", data: Buffer.alloc(ops.LIMITS.maxBytes + 1) }]));
  assert.equal((await call("POST", `/bots/${bot}/files/extract`, { path: "bomb.zip", confirm: true })).status, 413);
  assert.ok(!existsSync(lib("bomb")));
  assert.equal((await call("POST", `/bots/${bot}/files/extract`, { path: "notes2.zip", confirm: true })).status, 404);
  assert.equal((await call("POST", `/bots/${bot}/files/extract`, { path: "pack.zip" })).status, 400, "asks first");
});

test("extract a tar: files and folders only; a link or an absolute path refuses the archive", async () => {
  const tar = async (entries: any[]) => { const parts: Buffer[] = []; for await (const b of tarStream(entries, { files: 0, bytes: 0, changed: [] })) parts.push(b); return Buffer.concat([...parts, Buffer.alloc(1024)]); };
  writeFileSync(lib("t.tar"), await tar([{ name: "d", type: "dir", mode: 0o755, mtime: 0 }, { name: "d/x.txt", type: "file", mode: 0o644, mtime: 0, data: Buffer.from("tar!"), size: 4 }]));
  const r = await call("POST", `/bots/${bot}/files/extract`, { path: "t.tar", confirm: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(readFileSync(lib("t/d/x.txt"), "utf8"), "tar!");
  writeFileSync(lib("l.tar"), await tar([{ name: "evil", type: "symlink", mode: 0o777, mtime: 0, linkname: "/etc/passwd" }]));
  assert.equal((await call("POST", `/bots/${bot}/files/extract`, { path: "l.tar", confirm: true })).status, 400);
  assert.ok(!existsSync(lib("l")));
});
