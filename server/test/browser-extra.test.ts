import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { mustRun } from "./require-env.js";

// Sweep of agent-browser / chrome-devtools-mcp (agent/tools-browserplus.ts, browser-extra.ts): full-page and element
// pictures, dark mode and phone size for one look, PDF into the library, a page compared with a saved version, signing
// out of one site only, scrolling sideways / right-click / drag by reference, Tab after typing, a batch of safe actions
// (a committing click refused), the bot computer's clipboard, a reduced screen_view. On a real bot computer (Docker).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-bextra-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.MAX_DESKTOPS = "4";
process.env.DEFAULT_MODEL = "demo:demo";

const { compareStates, forModel } = await import("../src/agent/tools-browserplus.js");
const sharp = (await import("sharp")).default;

test("compareStates: lines, controls and the share of the picture that changed", async () => {
  const red = await sharp({ create: { width: 200, height: 100, channels: 3, background: { r: 200, g: 0, b: 0 } } }).png().toBuffer();
  const half = await sharp(red).composite([{ input: await sharp({ create: { width: 100, height: 100, channels: 3, background: { r: 0, g: 0, b: 200 } } }).png().toBuffer(), left: 100, top: 0 }]).png().toBuffer();
  const d = await compareStates({ url: "u", title: "t", text: "Price 10 €\nHello", controls: [["button", "Buy"]], shot: "" }, { url: "u", title: "t", text: "Price 12 €\nHello", controls: [["button", "Buy"], ["link", "Sale"]], shot: "" }, red, half);
  assert.deepEqual(d.added, ["Price 12 €"]);
  assert.deepEqual(d.removed, ["Price 10 €"]);
  assert.deepEqual(d.cAdded, ["link “Sale”"]);
  assert.equal(d.pixels, 50);
  assert.deepEqual(d.box, { left: 50, top: 0, right: 100, bottom: 100 });
  const tall = await sharp({ create: { width: 1000, height: 20000, channels: 3, background: { r: 9, g: 9, b: 9 } } }).png().toBuffer();
  const m = await forModel(tall);
  assert.equal(m.cut, true);
  assert.ok(m.height <= 7800 && m.width <= 1280);
});

const { docker } = await import("../src/linux.js");
const dockerUp = (await docker(["info"], { timeoutMs: 8000 }).catch(() => ({ code: 1 }))).code === 0;

const PAGE = `<!doctype html><html lang="en"><head><title>Extras</title><style>
:root { color-scheme: light dark } body { background: #fff; color: #111; font: 16px sans-serif }
@media (prefers-color-scheme: dark) { body { background: #000; color: #eee } }
#tall { height: 3000px; background: linear-gradient(#fff, #4af) }
#strip { width: 300px; overflow-x: auto; white-space: nowrap; border: 1px solid #888 } #strip span { display: inline-block; width: 200px }
#box { width: 120px; height: 60px; background: #f80 } #knob { position: absolute; left: 20px; top: 20px; width: 40px; height: 40px; background: #08f }
</style></head><body><h1 id="h">Extras</h1>
<label>First <input id="first"></label> <label>Second <input id="second"></label>
<div id="strip"><button>One</button><span>Two</span><span>Three</span></div>
<button id="menu" oncontextmenu="document.title='menu-opened'; return false">Menu here</button>
<button id="ok" onclick="document.getElementById('h').textContent='Clicked ok'">Plain button</button>
<button id="pay" onclick="document.title='paid'">Pay now</button>
<div style="position:relative;height:100px"><div id="knob" role="slider" aria-label="Knob" tabindex="0" aria-valuenow="0"></div></div>
<script>
document.cookie = 'sess=abc; path=/'; localStorage.setItem('k', 'v');
const k = document.getElementById('knob'); let down = null;
k.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
addEventListener('pointerup', (e) => { if (down) { k.style.left = (20 + e.clientX - down[0]) + 'px'; k.setAttribute('aria-valuenow', String(Math.round(e.clientX - down[0]))); document.title = 'dragged ' + Math.round(e.clientX - down[0]); down = null; } });
</script><div id="tall">Long part</div><p>The end</p></body></html>`;

if (!dockerUp) test("browser extras on the real browser (needs Docker)", { skip: mustRun("docker", "Docker is not running") }, () => {});
else {
  const { initComputer, screen, workspaceOf } = await import("../src/computer.js");
  const { containerName, linuxScreen } = await import("../src/linux.js");
  const { builtinTools } = await import("../src/agent/tools.js");
  const { bots, users } = await import("../src/store.js");
  await initComputer();
  const user = users.create("extras@example.com", "Léa", "x", "en");
  const bot = bots.create(user.id, { name: "Extras", autonomy: "balanced" });
  const B = bot.id;
  after(async () => { await linuxScreen.destroy(B).catch(() => {}); });
  const tool = (name: string) => builtinTools().find((t) => t.spec.name === name)!;
  const ctx = () => ({ bot: bots.byId(B)!, user, depth: 0, signal: new AbortController().signal }) as never;
  const refOf = (s: string, name: string) => new RegExp(`\\[([0-9a-f]{4}\\.\\d+)\\] \\w+ "${name}"`).exec(s)?.[1] ?? "";
  const evalIn = async (expression: string) => (await linuxScreen.targetAt(B, expression))?.target as Record<string, unknown> | null;
  const whole = (o: unknown) => JSON.stringify(o).slice(0, 1500);
  const img = (o: { content: unknown }) => (Array.isArray(o.content) ? o.content.find((b: { type: string }) => b.type === "image") as { data: string } | undefined : undefined);
  const snap = async () => String((await tool("element_snapshot").run({}, ctx())).content);

  before(async () => {
    writeFileSync(path.join(workspaceOf(B), "extras.html"), PAGE);
    await screen.wake(B, user.id);
    await docker(["exec", "-d", "-w", "/root/files", containerName(B), "python3", "-m", "http.server", "8063", "--bind", "127.0.0.1"]);
    await new Promise((r) => setTimeout(r, 800));
    const opened = await tool("browser_open").run({ url: "http://127.0.0.1:8063/extras.html" }, ctx());
    assert.ok(!opened.isError, whole(opened));
  });

  test("browser_screenshot: the whole page, one element, dark and phone for one look (then back), saved when asked", async () => {
    const full = await tool("browser_screenshot").run({ full_page: true, save: true, name: "Extras page" }, ctx());
    assert.ok(!full.isError, whole(full));
    const text = (full.content as { text?: string }[])[0].text!;
    assert.match(text, /The whole page \(\d+×(3\d{3}|4\d{3})\)/, text);
    const rel = /Saved in your files as (screenshots\/extras-page-[\w-]+\.png)/.exec(text)?.[1];
    assert.ok(rel && existsSync(path.join(workspaceOf(B), rel)), text);
    const meta = await sharp(readFileSync(path.join(workspaceOf(B), rel!))).metadata();
    assert.ok((meta.height ?? 0) > 3000, `full height kept in the file (${meta.height})`);
    const s = await snap();
    const el = await tool("browser_screenshot").run({ ref: refOf(s, "Plain button") }, ctx());
    assert.ok(!el.isError, whole(el));
    const em = await sharp(Buffer.from(img(el)!.data, "base64")).metadata();
    assert.ok((em.width ?? 999) < 400 && (em.height ?? 999) < 100, `an element, not the page (${em.width}×${em.height})`);
    const dark = await tool("browser_screenshot").run({ dark: true, phone: true }, ctx());
    assert.ok(!dark.isError, whole(dark));
    if (process.env.SHOT_DIR) writeFileSync(path.join(process.env.SHOT_DIR, "dark.jpg"), Buffer.from(img(dark)!.data, "base64"));
    const stats = await sharp(await sharp(Buffer.from(img(dark)!.data, "base64")).extract({ left: 2, top: 2, width: 20, height: 20 }).toBuffer()).stats();
    assert.ok(stats.channels[0].mean < 60, `dark background (${stats.channels[0].mean})`);
    const back = await evalIn("({ dark: matchMedia('(prefers-color-scheme: dark)').matches, w: innerWidth })");
    assert.equal(back?.dark, false, "dark mode reset after the picture");
    assert.ok(Number(back?.w) > 600, `phone size reset after the picture (${back?.w})`);
  });

  test("browser_pdf saves the page into the library", async () => {
    const out = await tool("browser_pdf").run({ name: "Extras" }, ctx());
    assert.ok(!out.isError, whole(out));
    const rel = /as (pages\/extras-[\w-]+\.pdf)/.exec(String(out.content))?.[1];
    assert.ok(rel, String(out.content));
    assert.equal(readFileSync(path.join(workspaceOf(B), rel!)).subarray(0, 4).toString(), "%PDF");
  });

  test("page_version: save, change the page, compare (text, controls, picture)", async () => {
    assert.ok(!(await tool("page_version").run({ action: "save", name: "before change" }, ctx())).isError);
    await evalIn("(document.getElementById('h').textContent = 'Changed title', document.body.insertAdjacentHTML('afterbegin', '<a href=\"#x\">New link</a>'), { ok: 1 })");
    const cmp = await tool("page_version").run({ action: "compare", name: "before change" }, ctx());
    assert.ok(!cmp.isError, whole(cmp));
    const t = String(cmp.content);
    assert.match(t, /Text added \(\d+\):(\n  .*)*Changed title/);
    assert.match(t, /Text gone \(\d+\):\n  Extras/);
    assert.match(t, /Controls added \(1\):\n  link “New link”/);
    assert.match(t, /Picture: [\d.]+% of it changed/);
    assert.equal((await tool("page_version").run({ action: "compare", name: "never saved" }, ctx())).isError, true);
  });

  test("element_type then Tab moves to the next field; element_scroll sideways; right-click; drag", async () => {
    let s = await snap();
    assert.ok(refOf(s, "First"), s);
    const typed = await tool("element_type").run({ ref: refOf(s, "First"), text: "Léa", then: "tab" }, ctx());
    assert.match(String(typed.content), /verified.*then pressed Tab/, whole(typed));
    assert.equal((await evalIn("({ id: document.activeElement.id })"))?.id, "second");
    s = await snap();
    const sc = await tool("element_scroll").run({ ref: refOf(s, "One"), direction: "right", amount: 2 }, ctx());
    assert.ok(!sc.isError, whole(sc));
    assert.doesNotMatch(String(sc.content), /nothing moved/);
    assert.ok(Number((await evalIn("({ x: document.getElementById('strip').scrollLeft })"))?.x) > 0, "scrolled sideways");
    s = await snap();
    assert.ok(!(await tool("element_right_click").run({ ref: refOf(s, "Menu here") }, ctx())).isError);
    assert.equal((await evalIn("({ t: document.title })"))?.t, "menu-opened");
    s = await snap();
    const dr = await tool("element_drag").run({ ref: refOf(s, "Knob"), dx: 80, dy: 0 }, ctx());
    assert.ok(!dr.isError, whole(dr));
    assert.match(String((await evalIn("({ t: document.title })"))?.t), /^dragged (7\d|8\d)$/);
  });

  test("element_batch: safe steps in one call; a committing click stops it (nothing paid)", async () => {
    await evalIn("(document.title = 'Extras', { ok: 1 })");
    const s = await snap();
    const out = await tool("element_batch").run({ steps: [{ action: "type", ref: refOf(s, "Second"), text: "Martin", clear: true }, { action: "click", ref: refOf(s, "Plain button") }, { action: "click", ref: refOf(s, "Pay now") }, { action: "type", ref: refOf(s, "First"), text: "never" }] }, ctx());
    assert.equal(out.isError, true, whole(out));
    const t = String(out.content);
    assert.match(t, /^1\. Typed 6 characters/m);
    assert.match(t, /^2\. Clicked button “Plain button”/m);
    assert.match(t, /^3\. “Pay now” commits something: not done in a batch/m);
    assert.doesNotMatch(t, /^4\./m, "nothing after the stop");
    const now = await evalIn("({ t: document.title, h: document.getElementById('h').textContent, second: document.getElementById('second').value, first: document.getElementById('first').value })");
    assert.equal(now?.t, "Extras", "not paid");
    assert.equal(now?.h, "Clicked ok");
    assert.equal(now?.second, "Martin");
    assert.notEqual(now?.first, "never");
  });

  test("screen_clipboard writes and reads the bot computer's clipboard; screen_view small is reduced", async () => {
    const w = await tool("screen_clipboard").run({ action: "write", text: "Zb1-clip" }, ctx());
    assert.ok(!w.isError, whole(w));
    const r = await tool("screen_clipboard").run({ action: "read" }, ctx());
    assert.match(String(r.content), /Zb1-clip/, whole(r));
    const small = await tool("screen_view").run({ size: "small", fresh: true }, ctx());
    const m = await sharp(Buffer.from(img(small)!.data, "base64")).metadata();
    assert.ok((m.width ?? 9999) <= 720, `reduced (${m.width})`);
    assert.match(JSON.stringify(small.content), /reduced picture/);
  });

  test("browser_signout: one site's cookies and storage only", async () => {
    assert.equal((await evalIn("({ c: document.cookie, k: localStorage.getItem('k') })"))?.c, "sess=abc");
    const out = await tool("browser_signout").run({ site: "127.0.0.1" }, ctx());
    assert.ok(!out.isError, whole(out));
    assert.match(String(out.content), /1 cookie deleted/);
    const now = await evalIn("({ c: document.cookie, k: localStorage.getItem('k') })");
    assert.equal(now?.c, "");
    assert.equal(now?.k, null);
    assert.ok(tool("browser_signout").gate!({ site: "example.com" }, {} as never), "asked first");
  });
}
