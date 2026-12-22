import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

// A bot's library and the team folder are also written by the bots' computers: links may be in them. What the server
// writes, reads or removes there stays there. Everything is in a temporary folder of the test, "outside" included.
const ROOT = realpathSync(mkdtempSync(path.join(tmpdir(), "sklubot-links-")));
process.env.DATA_DIR = path.join(ROOT, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "demo:demo";

const { workspaceOf, teamDirOf } = await import("../src/computer.js");
const { browserPlusTools, helper } = await import("../src/agent/tools-browserplus.js");
const { bots, users } = await import("../src/store.js");
const lock = await import("../src/teamlock.js");
const sharp = (await import("sharp")).default;

const LINKS = process.platform === "win32" ? "Windows host: symbolic links need Developer Mode" : false;
const user = users.create("liens@example.com", "Léa", "x", "en");
const bot = bots.create(user.id, { name: "Liens", autonomy: "balanced" });
const lib = (rel: string) => path.join(workspaceOf(bot.id), rel);
const outside = path.join(ROOT, "outside");
const out = (rel: string) => path.join(outside, rel);
const png = (r: number) => sharp({ create: { width: 40, height: 20, channels: 3, background: { r, g: 0, b: 0 } } }).png().toBuffer();
const red = await png(200), black = await png(0);
const SECRET = "KEEP-ME-OUTSIDE";

const realOp = helper.op;
after(() => { helper.op = realOp; rmSync(ROOT, { recursive: true, force: true }); });
beforeEach(() => {
  rmSync(workspaceOf(bot.id), { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  mkdirSync(outside);
});

/** The page in front, as the computer's helper answers it: it writes its picture in the library, then says where. */
const page = (text: string, picture: Buffer) => {
  helper.op = (async (_c: unknown, req: { op: string; path?: string }) => {
    if (req.path) { mkdirSync(path.dirname(lib(req.path)), { recursive: true }); writeFileSync(lib(req.path), picture); }
    return { ok: true, url: "https://example.com/", title: "Prices", text, controls: [["button", "Buy"]], path: `/root/files/${req.path}`, shot: `/root/files/${req.path}`, bytes: picture.length };
  }) as typeof helper.op;
};
/** The answer of a tool: its text, or the error it stopped with. */
const run = async (name: string, args: Record<string, unknown>) => {
  try { return JSON.stringify(await browserPlusTools.find((t) => t.spec.name === name)!.run(args, { bot, user, depth: 0, signal: new AbortController().signal } as never)); }
  catch (err) { return `error: ${(err as Error).message}`; }
};
const version = (action: "save" | "compare", name = "v1") => run("page_version", { action, name });

test("page_version: a version is saved, then compared, in the bot's files", async () => {
  page("Price 10 €", red);
  assert.match(await version("save"), /Saved the version/);
  assert.equal(JSON.parse(readFileSync(lib("page-versions/v1/page.json"), "utf8")).text, "Price 10 €");
  page("Price 12 €", black);
  const cmp = await version("compare");
  assert.match(cmp, /Picture: 100% of it changed/);
  assert.match(cmp, /Price 12 €/);
  assert.match(cmp, /Price 10 €/);
  page("Price 14 €", black);
  assert.match(await version("save"), /Saved the version/, "saved again over the first one");
  assert.equal(JSON.parse(readFileSync(lib("page-versions/v1/page.json"), "utf8")).text, "Price 14 €");
  assert.match(await version("compare", "never"), /No saved version/);
});

test("page_version save: a link in the place of its file leaves the file it names as it was", { skip: LINKS }, async () => {
  writeFileSync(out("base.db"), SECRET);
  mkdirSync(lib("page-versions/v1"), { recursive: true });
  symlinkSync(out("base.db"), lib("page-versions/v1/page.json"));
  page("Price 10 €", red);
  const said = await version("save");
  assert.equal(readFileSync(out("base.db"), "utf8"), SECRET);
  assert.match(said, /goes through a link/);
});

test("page_version save: a link in the place of one of its folders creates nothing where it leads", { skip: LINKS }, async () => {
  // The answer comes with no picture written: only what the server does itself is looked at.
  helper.op = (async () => ({ ok: true, url: "u", title: "t", text: "x", controls: [], shot: "/root/files/x.png" })) as typeof helper.op;
  symlinkSync(outside, lib("page-versions"));
  assert.match(await version("save"), /goes through a link/);
  assert.deepEqual(readdirSync(outside), []);
  rmSync(lib("page-versions"));
  mkdirSync(lib("page-versions"));
  symlinkSync(outside, lib("page-versions/v1"));
  assert.match(await version("save"), /goes through a link/);
  assert.deepEqual(readdirSync(outside), []);
});

test("page_version compare: nothing is read through a link", { skip: LINKS }, async () => {
  writeFileSync(out("state.json"), JSON.stringify({ url: "u", title: "t", text: `${SECRET}\nline`, controls: [], shot: "" }));
  writeFileSync(out("photo.png"), red);
  page("Price 10 €", red);
  await version("save");
  rmSync(lib("page-versions/v1/page.json"));
  symlinkSync(out("state.json"), lib("page-versions/v1/page.json"));
  assert.doesNotMatch(await version("compare"), new RegExp(SECRET));
  rmSync(lib("page-versions/v1/page.json"));
  await version("save");
  rmSync(lib("page-versions/v1/shot.png"));
  symlinkSync(out("photo.png"), lib("page-versions/v1/shot.png"));
  assert.match(await version("compare"), /^error: /);
});

test("browser_screenshot: the picture is read and removed in the bot's files only", { skip: LINKS }, async () => {
  page("x", red);
  assert.match(await run("browser_screenshot", {}), /What shows of Prices/);
  assert.deepEqual(readdirSync(lib(".sklubot-tmp")), [], "the picture for one look is not kept");
  assert.match(await run("browser_screenshot", { save: true, name: "Prices" }), /Saved in your files as screenshots\/prices-/);
  // The folder is a link by the time the computer answers.
  writeFileSync(out("photo.png"), red);
  helper.op = (async () => {
    rmSync(lib(".sklubot-tmp"), { recursive: true, force: true });
    symlinkSync(outside, lib(".sklubot-tmp"));
    return { ok: true, title: "t", url: "u", path: "/root/files/.sklubot-tmp/photo.png", bytes: 1 };
  }) as typeof helper.op;
  assert.match(await run("browser_screenshot", {}), /goes through a link/);
  assert.ok(existsSync(out("photo.png")), "the file outside is still there");
});

test("the list of team locks: a link in its place is replaced by the list, the file it named stays as it was", { skip: LINKS }, () => {
  lock.resetTeamLocks();
  const lea = { id: "bot_lea", userId: user.id, name: "Léa" };
  const list = path.join(teamDirOf(user.id), lock.LOCKS_FILE);
  writeFileSync(out("base.db"), SECRET);
  symlinkSync(out("base.db"), list);
  assert.ok("lock" in lock.takeLock(lea, "clients/liste.csv", 5));
  assert.equal(readFileSync(out("base.db"), "utf8"), SECRET);
  assert.ok(lstatSync(list).isFile());
  assert.equal(JSON.parse(readFileSync(list, "utf8")).verrous[0].fichier, "clients/liste.csv");
  assert.deepEqual(readdirSync(teamDirOf(user.id)), [lock.LOCKS_FILE], "nothing else is left beside it");
  rmSync(list);
  symlinkSync(out("base.db"), list);
  assert.equal(lock.releaseLock(lea, "clients/liste.csv"), true);
  assert.ok(!existsSync(list) && readFileSync(out("base.db"), "utf8") === SECRET);
});
