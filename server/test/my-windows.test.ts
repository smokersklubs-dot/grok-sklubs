import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Sweep of agent-desktop (agent/mywindows.ts, Relais 1.10): windows by id, move / resize, closing an app and the
// clipboard (a card every time), clicks on a secondary screen, whether an accessibility action took, and whether
// trying again is safe. The relay calls are replaced: no device.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mywin-"));
process.env.SESSION_SECRET = "mywin-secret-mywin-secret-mywin-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { builtinTools } = await import("../src/agent/tools.js");
const { myWindowTools, winCalls, noteWindows, titleOfWindow, windowIdArg, retryLine, noteOtherShot } = await import("../src/agent/mywindows.js");
const { relayCalls, setWaitSleep } = await import("../src/agent/mycomputerplus.js");
const { tookWords } = await import("../src/agent/myui.js");
const { users, bots } = await import("../src/store.js");

const owner = users.create("mywin@test.local", "A", "unused", "fr");
const bot = bots.create(owner.id, { name: "Fenêtres" });
const ctx = { bot, user: owner, depth: 0, signal: AbortSignal.timeout(5000), thread: 0, origin: "user" } as any;
const target = { id: "dev1", name: "portable", label: "portable de Léa", kind: "computer", platform: "win32" };
const sent: { op: string; args: any }[] = [];
let answers: any[] = [];
const fakeAct = (async (_c: any, _t: any, op: string, args: any) => { sent.push({ op, args }); return answers.shift() ?? { ok: true, result: {} }; }) as any;
winCalls.inSession = (async (_c: any, _a: any, _n: any, _r: any, fn: any) => fn(target)) as any;
winCalls.act = fakeAct;
winCalls.has = () => true;
relayCalls.inSession = winCalls.inSession as any;
relayCalls.act = fakeAct;
setWaitSleep(async () => {});
const tool = (n: string) => myWindowTools.find((t) => t.spec.name === n)!;

test("the new tools are offered with the user's computer tools", () => {
  const names = builtinTools({}).map((t) => t.spec.name);
  for (const n of ["my_window_move", "my_app_close", "my_clipboard", "my_click_other"]) assert.ok(names.includes(n), n);
});

test("my_windows lines carry the id; keep-out windows unnamed; ids parsed with or without brackets", () => {
  const lines = noteWindows(owner.id, "dev1", [{ id: "window:11:0", title: "Rapport.docx - Word" }, { id: "bad id", title: "Notes" }, { title: "" }]);
  assert.deepEqual(lines, ["[window:11:0] Rapport.docx - Word", "Notes"]);
  assert.equal(titleOfWindow(owner.id, "dev1", "window:11:0"), "Rapport.docx - Word");
  assert.equal(windowIdArg("[window:11:0]"), "window:11:0");
  assert.equal(windowIdArg("window:11"), "");
});

test("my_window_move: by id (title of the last list kept for an older Relais); sizes and positions checked", async () => {
  sent.length = 0;
  answers = [{ ok: true, result: { moved: true, title: "Rapport.docx - Word" } }];
  const out = await tool("my_window_move").run({ id: "window:11:0", x: 0, y: 0, width: 1200, height: 800 }, ctx);
  assert.equal(out.isError, undefined, String(out.content));
  assert.deepEqual(sent[0], { op: "window.move", args: { id: "window:11:0", title: "Rapport.docx - Word", x: 0, y: 0, width: 1200, height: 800 } });
  assert.match(String(out.content), /Moved “Rapport\.docx - Word” to \(0, 0\), size 1200×800/);
  assert.equal((await tool("my_window_move").run({ id: "window:11:0", x: 5 }, ctx)).isError, true, "x without y");
  assert.equal((await tool("my_window_move").run({}, ctx)).isError, true);
  assert.equal((await tool("my_window_move").run({ title: "1Password", x: 1, y: 1 }, ctx)).isError, true, "a refused app is never moved");
});

test("my_app_close and my_clipboard: a card every time (never Always), the computer asks too", async () => {
  const c = { botId: bot.id, userId: owner.id, tainted: false } as any;
  // No device is linked: the control card is not shown (the tool explains) — the gate shape is checked on the factory.
  for (const n of ["my_app_close", "my_clipboard"]) assert.equal(typeof tool(n).gate, "function", n);
  assert.equal(tool("my_app_close").gate!({ app: "TextEdit" }, c), null, "no linked computer: the tool itself says so");
  sent.length = 0;
  answers = [{ ok: true, result: { asked: true } }];
  const closed = await tool("my_app_close").run({ app: "TextEdit" }, ctx);
  assert.deepEqual(sent[0], { op: "app.close", args: { name: "TextEdit" } });
  assert.match(String(closed.content), /may be asking to save/);
  assert.equal((await tool("my_app_close").run({ app: "Terminal" }, ctx)).isError, true, "a terminal is never closed by the bot");
  assert.equal((await tool("my_app_close").run({ app: "x; rm -rf ~" }, ctx)).isError, true);
  answers = [{ ok: true, result: { text: "ma note sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE fin", length: 60 } }];
  const read = await tool("my_clipboard").run({ action: "read" }, ctx);
  assert.match(String(read.content), /outside content/);
  assert.doesNotMatch(String(read.content), /FAKEFAKEFAKE/, "a key on the clipboard is masked");
  answers = [{ ok: true, result: { written: 5 } }];
  const w = await tool("my_clipboard").run({ action: "write", text: "hello" }, ctx);
  assert.deepEqual(sent.at(-1), { op: "clipboard.write", args: { text: "hello" } });
  assert.match(String(w.content), /Put 5 characters/);
});

test("my_click_other: look first, inside the picture, scaled to that screen, sent with display", async () => {
  winCalls.guard = (async () => ({ expect: { app: "Word" } })) as any;
  assert.match(String((await tool("my_click_other").run({ screen: 2, x: 10, y: 10 }, ctx)).content), /Look at screen 2 with my_screen_other first/);
  noteOtherShot("dev1", 2, { width: 1280, height: 720, screenWidth: 2560, screenHeight: 1440 });
  assert.equal((await tool("my_click_other").run({ screen: 2, x: 2000, y: 10 }, ctx)).isError, true);
  assert.equal((await tool("my_click_other").run({ screen: 1, x: 1, y: 1 }, ctx)).isError, true, "the main screen is my_click");
  sent.length = 0;
  answers = [{ ok: true, result: {} }];
  const out = await tool("my_click_other").run({ screen: 2, x: 640, y: 360 }, ctx);
  assert.equal(out.isError, undefined, String(out.content));
  assert.deepEqual(sent[0], { op: "mouse.click", args: { x: 1280, y: 720, button: "left", double: false, display: 1, expect: { app: "Word" } } });
});

test("my_window_wait by id: waits until that very window has closed", async () => {
  answers = [{ ok: true, result: { windows: [{ id: "window:11:0", title: "Rapport.docx - Word" }] } }, { ok: true, result: { windows: [{ id: "window:12:0", title: "Rapport.docx - Word" }] } }];
  const plus = builtinTools({}).find((t) => t.spec.name === "my_window_wait")!;
  const out = await plus.run({ id: "window:11:0", gone: true, seconds: 5 }, ctx);
  assert.match(String(out.content), /window:11:0 \(“Rapport\.docx - Word”\) has closed \(after 1 s\)/);
});

test("an accessibility action says whether it took; an older Relais says nothing new", () => {
  assert.match(tookWords({ took: true, now: { value: "zoe@example.com" } }, "set_value")!, /It took .* it now reads “zoe@example\.com”/);
  assert.match(tookWords({ took: false, now: { value: "zo" } }, "set_value")!, /did NOT take/);
  assert.match(tookWords({ took: null, now: {} }, "press")!, /cannot be checked/);
  assert.match(tookWords({ took: null, gone: true }, "press")!, /gone/);
  assert.equal(tookWords({ done: true }, "press"), null);
});

test("errors say whether trying again is safe", () => {
  assert.match(retryLine("stale_ref", true), /trying again is safe/);
  assert.match(retryLine("internal"), /may have been done/);
  assert.match(retryLine("whatever", false), /look first/);
  assert.equal(retryLine("whatever"), "");
});
