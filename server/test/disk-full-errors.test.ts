import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";

// Server disk full during a write. SQLite then ends the transaction by itself (sqlite.org/lang_transaction.html, « Response
// To Errors Within A Transaction »): the ROLLBACK that follows must not replace the real error with « cannot rollback », and
// the person must read that the server has no room left. The full disk is a page limit on a throwaway database.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-diskfull-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://sklubot.example";
const { db, q } = await import("../src/db.js");
const { api } = await import("../src/routes.js");
const { classifyFailure } = await import("../src/agent/failures.js");
const { missionSavepoint } = await import("../src/agent/mission-queue-link.js");

const pages = () => Number((q.get("PRAGMA page_count") as { page_count: number }).page_count);
const full = () => { db.exec(`PRAGMA max_page_count = ${pages()}`); };
const room = () => { db.exec("PRAGMA max_page_count = 1073741823"); };
after(room);
q.run("CREATE TABLE zz_big (v TEXT)");
const fill = () => { for (let i = 0; i < 200; i++) q.run("INSERT INTO zz_big (v) VALUES (?)", "x".repeat(20_000)); };
const caught = (fn: () => unknown): any => { try { fn(); } catch (e) { return e; } return null; };

test("a transaction that fails because the disk is full keeps its own error, and the next one works", () => {
  full();
  const e = caught(() => q.tx(fill));
  assert.match(e?.message ?? "", /database or disk is full/);
  assert.equal(e.errcode, 13);
  room();
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM zz_big")!.n, 0, "nothing half written");
  q.tx(() => q.run("INSERT INTO zz_big (v) VALUES ('ok')"));
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM zz_big")!.n, 1);
  // An ordinary failure is undone as before.
  assert.match(caught(() => q.tx(() => { q.run("DELETE FROM zz_big"); throw new Error("refusé"); })).message, /refusé/);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM zz_big")!.n, 1);
});

test("the same inside a savepoint of a larger transaction", () => {
  full();
  const e = caught(() => q.tx(() => missionSavepoint(db, fill)));
  assert.match(e?.message ?? "", /database or disk is full/);
  room();
  q.tx(() => q.run("INSERT INTO zz_big (v) VALUES ('encore')"));
});

test("no transaction of the server runs a bare ROLLBACK in its error path (sqltx.ts rollback() does it)", () => {
  const src = path.join(import.meta.dirname, "..", "src");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
  const bare = walk(src).filter((f) => /\.exec\("ROLLBACK/.test(readFileSync(f, "utf8"))).map((f) => path.relative(src, f));
  assert.deepEqual(bare, []);
});

test("a full disk is told as such: 507 disk_full in the reader's language; and a bot's failure is the server's fault", async () => {
  const send = async (url: string, lang: string, body: unknown, cookie = "") => {
    const r = await api.request(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://sklubot.example", host: "sklubot.example", "accept-language": lang, cookie }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
  };
  const su = await send("/auth/signup", "fr", { email: "p@exemple.test", password: "mot-de-passe-1", name: "P", locale: "fr", acceptTerms: true });
  assert.equal(su.status, 200, JSON.stringify(su.json));
  const bot = await send("/bots", "fr", { name: "Juno" }, su.cookie);
  const skill = (name: string) => send(`/bots/${bot.json.bot.id}/skills`, "fr", { name, description: "d", body: "x".repeat(15_000) }, su.cookie);
  full();
  const r = await skill("trop");
  assert.deepEqual([r.status, r.json.code], [507, "disk_full"], JSON.stringify(r.json));
  assert.match(r.json.error, /serveur n'a plus de place/);
  assert.ok(!/SQLITE|rollback|database/i.test(r.json.error), "no database words");
  room();
  assert.equal((await skill("ensuite")).status, 200, "and it works again once there is room");
  const err = new DatabaseSync(":memory:");
  err.exec("PRAGMA max_page_count = 2; CREATE TABLE t (v TEXT)");
  assert.equal(classifyFailure({ err: caught(() => err.prepare("INSERT INTO t VALUES (?)").run("x".repeat(100_000))) }).cls, "server_fault");
  // A file of the server that cannot be written: its own disk, not the bot's computer.
  assert.equal(classifyFailure({ err: Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }) }).cls, "server_fault");
  assert.equal(classifyFailure({ text: "tar: write error: No space left on device" }).cls, "computer_down");
});
