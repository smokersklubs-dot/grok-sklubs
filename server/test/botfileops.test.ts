import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { serve } from "@hono/node-server";
import { Hono } from "hono";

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
const { tr } = await import("../src/i18n.js");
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
  await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse-test" });
  bot = (await call("POST", "/bots", { name: "Lea" })).json.bot.id;
  other = ((await call("POST", "/auth/signup", { email: "b@example.com", name: "B", password: "motdepasse-test" }, "")).set ?? "").split(";")[0];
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

test("a deletion says which copy was kept, so that it can be undone; above the size limit it says that nothing was kept", async () => {
  const { KEPT_COPY_MAX_BYTES } = await import("../src/clientshared/keptfiles.js");
  assert.equal(ops.LIMITS.versionBytes, KEPT_COPY_MAX_BYTES, "the question asked in the app and the server follow the same limit");
  const bytes = randomBytes(300);
  writeFileSync(lib("facture été.pdf"), bytes);
  const gone = await call("POST", `/bots/${bot}/files/delete`, { path: "facture été.pdf", confirm: true });
  assert.equal(gone.status, 200);
  assert.equal(gone.json.kept, (await call("GET", `/bots/${bot}/files/versions?path=${encodeURIComponent("facture été.pdf")}`)).json.versions[0].id);
  assert.equal((await call("POST", `/bots/${bot}/files/versions/restore`, { path: "facture été.pdf", id: gone.json.kept })).status, 200);
  assert.deepEqual(readFileSync(lib("facture été.pdf")), bytes, "the same file is back, byte for byte");
  const before = ops.LIMITS.versionBytes;
  ops.LIMITS.versionBytes = 100;
  try {
    const big = await call("POST", `/bots/${bot}/files/delete`, { path: "facture été.pdf", confirm: true });
    assert.deepEqual([big.status, big.json.kept], [200, null], "nothing kept: said, not implied");
    writeFileSync(lib("juste.bin"), Buffer.alloc(100));
    assert.ok((await call("POST", `/bots/${bot}/files/delete`, { path: "juste.bin", confirm: true })).json.kept, "a file of exactly the limit is kept");
  } finally { ops.LIMITS.versionBytes = before; }
  assert.equal((await call("POST", `/bots/${bot}/files/folder`, { path: "vide" })).status, 200);
  assert.equal((await call("POST", `/bots/${bot}/files/delete`, { path: "vide", confirm: true })).json.kept, null, "a folder has no copy");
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

// ── Archives that are not well made, and what stays behind them ──
const extract = (p: string) => call("POST", `/bots/${bot}/files/extract`, { path: p, confirm: true });
const tarOf = async (entries: any[]) => { const parts: Buffer[] = []; for await (const b of tarStream(entries, { files: 0, bytes: 0, changed: [] })) parts.push(b); return Buffer.concat(parts); };
const tarFile = (name: string, data: Buffer | string) => ({ name, type: "file", mode: 0o644, mtime: 0, data: Buffer.from(data as any) });
/** What is being unpacked: in the server's own folder, never in the library (whose hidden folders must stay free of it). */
const unpacking = path.join(config.dataDir, "incoming-archives");
const leftovers = () => [...(existsSync(unpacking) ? readdirSync(unpacking) : []), ...readdirSync(root).filter((n) => n.startsWith(".sklubot-"))];
/** The limit in use, for the time of a test (the tests above work with a small one). */
async function withLimit<T>(maxBytes: number, run: () => Promise<T>): Promise<T> { const was = ops.LIMITS.maxBytes; ops.LIMITS.maxBytes = maxBytes; try { return await run(); } finally { ops.LIMITS.maxBytes = was; } }

test("a refused archive leaves nothing behind: no folder, and no file kept open", { skip: process.platform !== "linux" ? "Linux only: reads /proc" : false }, async () => {
  const whole = await tarOf([tarFile("gros.bin", randomBytes(700_000))]);
  writeFileSync(lib("coupee.tar"), whole.subarray(0, 400_000));
  writeFileSync(lib("coupee.tgz"), gzipSync(whole).subarray(0, 400_000));
  writeFileSync(lib("abimee.tgz"), gzipSync(Buffer.concat([whole.subarray(0, 701_440), Buffer.alloc(512, "x"), Buffer.alloc(1024)])));
  for (const name of ["coupee.tar", "coupee.tgz", "abimee.tgz"]) {
    const r = await extract(name);
    assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.json)}`);
  }
  assert.deepEqual(leftovers(), []);
  const open = readdirSync("/proc/self/fd").map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ""; } }).filter((p) => p.includes(unpacking) || p.startsWith(root));
  assert.deepEqual(open, []);
});

test("everything that comes out of the decompression counts, even after the archive's end", async () => {
  const zeros = gzipSync(Buffer.alloc(16 * 1024 * 1024));
  writeFileSync(lib("suite.tgz"), Buffer.concat([gzipSync(await tarOf([tarFile("a.txt", "abc")])), ...Array.from({ length: 6 }, () => zeros)]));
  const r = await extract("suite.tgz");
  assert.equal(r.status, 413, JSON.stringify(r.json));
  assert.ok(!existsSync(lib("suite")) && !leftovers().length);
});

test("an archive whose names cannot exist here, or whose directory is wrong: a refusal that can be read, without a path of the server", async () => {
  const twice = [{ name: "a.txt", data: "un" }, { name: "a.txt", data: "deux" }], under = [{ name: "a", data: "un" }, { name: "a/b.txt", data: "deux" }];
  writeFileSync(lib("doublon.zip"), writeZip(twice));
  writeFileSync(lib("doublon.tar"), await tarOf(twice.map((f) => tarFile(f.name, f.data))));
  writeFileSync(lib("dessous.zip"), writeZip(under));
  writeFileSync(lib("dessous.tar"), await tarOf(under.map((f) => tarFile(f.name, f.data))));
  writeFileSync(lib("long.zip"), writeZip([{ name: `${"n".repeat(300)}.txt`, data: "x" }]));
  writeFileSync(lib("long.tar"), await tarOf([tarFile(`${"n".repeat(300)}.txt`, "x")]));
  writeFileSync(lib("chemin.zip"), writeZip([{ name: `${"d/".repeat(1_500)}x.txt`, data: "x" }]));
  writeFileSync(lib("chemin-long.zip"), writeZip([{ name: `${"d/".repeat(30_000)}x.txt`, data: "x" }]));
  const wrong = writeZip([{ name: "a.txt", data: "un" }]), at = wrong.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  wrong.writeUInt32LE(0x7ffffff0, at + 42);
  writeFileSync(lib("decalage.zip"), wrong);
  for (const name of ["doublon.zip", "doublon.tar", "dessous.zip", "dessous.tar", "long.zip", "long.tar", "chemin.zip", "chemin-long.zip", "decalage.zip"]) {
    const r = await extract(name);
    assert.equal(r.status, name === "chemin.zip" ? 413 : 400, `${name}: ${r.status} ${JSON.stringify(r.json)}`);
    assert.match(r.json.error, name === "decalage.zip" ? /damaged or incomplete/ : name === "chemin.zip" ? /too many folders/ : /same name, or a name is too long/, name);
    assert.ok(!existsSync(lib(name.replace(/\..*/, ""))), name);
  }
  writeFileSync(lib("coupee.tgz"), gzipSync(await tarOf([tarFile("a.txt", randomBytes(5000))])).subarray(0, 3000));
  writeFileSync(lib("coupee.tar"), (await tarOf([tarFile("a.txt", "abc")])).subarray(0, 700));
  for (const name of ["coupee.tgz", "coupee.tar"]) assert.equal((await extract(name)).json.error, "This archive is damaged or incomplete: nothing was extracted.", name);
  for (const text of ["This archive is damaged or incomplete: nothing was extracted.", "Two items of this archive have the same name, or a name is too long: refused, nothing was extracted.", "Once extracted this archive would take more than {mb} MB: refused.", "This archive has more than {n} files."])
    for (const lang of ["fr", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) assert.notEqual(tr(lang, text, { mb: 200, n: 2000 }), tr("en", text, { mb: 200, n: 2000 }), `${lang}: ${text}`);
  assert.equal(tr("fr", "Once extracted this archive would take more than {mb} MB: refused.", { mb: 200 }), "Une fois extraite, cette archive prendrait plus de 200 Mo : refusée.");
  assert.deepEqual(leftovers(), []);
});

test("names made to be slow to read do not keep the server waiting, as long or as many as an archive can hold", async () => {
  // A directory alone, without the flag for UTF-8: the names are read, and put in order, before anything else is checked.
  const zip = (count: number, name: Buffer) => {
    const head = Buffer.alloc(46), end = Buffer.alloc(22);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(name.length, 28);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
    return Buffer.concat([...Array.from({ length: count }, () => [head, name]).flat(), end]);
  };
  const was = ops.LIMITS.maxBytes; ops.LIMITS.maxBytes = 200 * 1024 * 1024; // as in use
  const marks = (bytes: number) => Buffer.from("\u0301\u0316".repeat(Math.floor(bytes / 4)));
  try { for (const [file, data] of [["un-nom.zip", zip(40, marks(65_000))], ["des-noms.zip", zip(2000, marks(4_096))], ["des-dossiers.zip", zip(2000, Buffer.from(`${"\u0301\u0316".repeat(240)}/`.repeat(4)))]] as const) {
    writeFileSync(lib(file), data);
    const start = performance.now(), r = await extract(file), took = performance.now() - start;
    assert.equal(r.status, 400, `${file}: ${JSON.stringify(r.json)}`);
    assert.ok(took < 2500, `${file}: ${Math.round(took)} ms`);
  } } finally { ops.LIMITS.maxBytes = was; }
  assert.deepEqual(leftovers(), []);
});

test("the folders that names alone ask for are counted too, and cannot be nested without end", async () => {
  const under = (n: number, depth: number) => Array.from({ length: n }, (_, i) => `f${i}/${"d/".repeat(depth - 1)}a.txt`);
  const both = async (name: string, names: string[]) => { writeFileSync(lib(`${name}.zip`), writeZip(names.map((n) => ({ name: n, data: "x" })))); writeFileSync(lib(`${name}.tar`), await tarOf(names.map((n) => tarFile(n, "x")))); };
  const was = ops.LIMITS.maxEntries;
  await both("profond", under(2, 300)); await both("dossiers", under(20, 15)); await both("projet-java", under(20, 5));
  try {
    for (const name of ["profond.zip", "profond.tar", "dossiers.zip", "dossiers.tar"]) {
      ops.LIMITS.maxEntries = name.startsWith("dossiers") ? 20 : was;
      const r = await extract(name);
      assert.equal(r.status, 413, `${name}: ${r.status} ${JSON.stringify(r.json)}`);
      assert.match(r.json.error, /too many folders/, name);
      assert.ok(!existsSync(lib(name.replace(/\..*/, ""))), name);
    }
    ops.LIMITS.maxEntries = 20;
    for (const name of ["projet-java.zip", "projet-java.tar"]) assert.equal((await extract(name)).json.files, 20, name);
  } finally { ops.LIMITS.maxEntries = was; }
  const text = "This archive has too many folders, or folders nested too deep: refused, nothing was extracted.";
  for (const lang of ["fr", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) assert.notEqual(tr(lang, text), text, lang);
  assert.deepEqual(leftovers(), []);
});

test("the extraction stops when the person who asked for it leaves", { timeout: 60_000 }, async () => {
  const zeros = gzipSync(Buffer.alloc(16 * 1024 * 1024));
  writeFileSync(lib("longue.tgz"), Buffer.concat([gzipSync(await tarOf([tarFile("a.txt", "abc")])), ...Array.from({ length: 768 }, () => zeros)]));
  const app = new Hono().route("/api", api as any);
  const http = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((r) => { if ((http as any).listening) r(); else http.once("listening", r); });
  try {
    await withLimit(64 * 1024 ** 3, async () => {
      const leave = new AbortController();
      const asked = fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/api/bots/${bot}/files/extract`, { method: "POST", headers: { "content-type": "application/json", cookie: jar }, body: JSON.stringify({ path: "longue.tgz", confirm: true }), signal: leave.signal });
      for (let i = 0; i < 100 && !leftovers().length; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(leftovers().length, 1, "the extraction is under way");
      leave.abort();
      await assert.rejects(asked);
      await new Promise((r) => setTimeout(r, 1000));
      assert.deepEqual(leftovers(), [], "its folder is gone one second later");
      assert.ok(!existsSync(lib("longue")));
    });
  } finally { http.close(); (http as any).closeAllConnections?.(); }
});

test("ordinary archives give the same files: a project's .tar.gz, a .zip of photos; two at once wait for each other", { skip: spawnSync("tar", ["--version"]).status !== 0 ? "no tar here" : false }, async () => {
  const src = mkdtempSync(path.join(tmpdir(), "sklubot-projet-"));
  const files: Record<string, Buffer> = { "projet/package.json": Buffer.from('{"name":"x"}'), "projet/src/été.ts": Buffer.from("export {};\n"), "projet/vide.txt": Buffer.alloc(0), [`projet/${"dossier-au-nom-assez-long/".repeat(6)}lisez-moi.md`]: Buffer.from("# loin"), "projet/build.bin": randomBytes(2_000_000) };
  for (const [name, data] of Object.entries(files)) { mkdirSync(path.dirname(path.join(src, name)), { recursive: true }); writeFileSync(path.join(src, name), data); }
  assert.equal(spawnSync("tar", ["-czf", lib("projet.tar.gz"), "-C", src, "projet"]).status, 0);
  const photos = Array.from({ length: 12 }, (_, i) => ({ name: `vacances/IMG_${i}.jpg`, data: randomBytes(500_000 + i) }));
  writeFileSync(lib("photos.zip"), writeZip([...photos, { name: "vacances/liste.txt", data: "photo ".repeat(50_000) }]));
  await withLimit(200 * 1024 * 1024, async () => {
    const [t, z] = await Promise.all([extract("projet.tar.gz"), extract("photos.zip")]);
    assert.deepEqual(t.json, { folder: "projet", files: 5, bytes: Object.values(files).reduce((n, b) => n + b.length, 0) });
    assert.deepEqual(z.json, { folder: "photos", files: 13, bytes: photos.reduce((n, p) => n + p.data.length, 0) + 300_000 });
  });
  for (const [name, data] of Object.entries(files)) assert.ok(readFileSync(lib(`projet/${name}`)).equals(data), name);
  for (const p of photos) assert.ok(readFileSync(lib(`photos/${p.name}`)).equals(p.data), p.name);
  assert.deepEqual(leftovers(), []);
});
