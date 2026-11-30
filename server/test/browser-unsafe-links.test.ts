import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { mustRun } from "./require-env.js";

// S2: a javascript:, data: or vbscript: link is never clicked by the bot in its own browser — by reference
// (element_click) or at a point (screen_click, the link under the point bound before the click). A normal link still is.
// On a real bot computer (Docker and the desktop image); the pure check runs everywhere.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-links-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.MAX_DESKTOPS = "4";
process.env.DEFAULT_MODEL = "demo:demo";

const { unsafeScheme, unsafeClick } = await import("../src/agent/unsafelink.js");

test("unsafeScheme reads the scheme as a browser does", () => {
  assert.equal(unsafeScheme("javascript:alert(1)"), "javascript");
  assert.equal(unsafeScheme("  JaVa\tScRiPt:alert(1)"), "javascript");
  assert.equal(unsafeScheme("java\nscript:x"), "javascript");
  assert.equal(unsafeScheme("data:text/html,<b>x</b>"), "data");
  assert.equal(unsafeScheme("VBScript:msgbox"), "vbscript");
  for (const ok of ["https://example.com/javascript:x", "/page?a=javascript:1", "#top", "mailto:a@b.c", "", "javascript"]) assert.equal(unsafeScheme(ok), "", ok);
  assert.match(String(unsafeClick({ seen_target: { label: "Run", host: "x", form: "", unsafeLink: "javascript" } })?.content), /never click such links/);
  assert.equal(unsafeClick({ seen_target: { label: "Run", host: "x", form: "" } }), null);
  assert.equal(unsafeClick({}), null);
});

const { docker } = await import("../src/linux.js");
const dockerUp = (await docker(["info"], { timeoutMs: 8000 }).catch(() => ({ code: 1 }))).code === 0;

const PAGE = `<!doctype html><html lang="en"><head><title>Links</title></head><body><h1>Links</h1>
<p><a id="js" href="javascript:document.title='pwned-js'">Run it</a></p>
<p><a id="sp" href="  JaVa&#9;Script:document.title='pwned-spaced'"><span>Spaced one</span></a></p>
<p><a id="dt" href="data:text/html,<script>opener&&(opener.document.title='pwned-data')</script>">Raw data</a></p>
<p><a id="vb" href="vbscript:msgbox(1)">Old script</a></p>
<p><a id="ok" href="#fine" onclick="document.title='fine'">Fine links list</a></p>
</body></html>`;

if (!dockerUp) test("unsafe links in the real browser (needs Docker)", { skip: mustRun("docker", "Docker is not running") }, () => {});
else {
  const { initComputer, screen, workspaceOf } = await import("../src/computer.js");
  const { containerName, linuxScreen } = await import("../src/linux.js");
  const { builtinTools } = await import("../src/agent/tools.js");
  const { bindCall } = await import("../src/agent/bind.js");
  const { bots, users } = await import("../src/store.js");
  await initComputer();
  const user = users.create("links@example.com", "Léa", "x", "en");
  const bot = bots.create(user.id, { name: "Careful", autonomy: "balanced" });
  const B = bot.id;
  after(async () => { await linuxScreen.destroy(B).catch(() => {}); });
  const tool = (name: string) => builtinTools().find((t) => t.spec.name === name)!;
  const ctx = () => ({ bot: bots.byId(B)!, user, depth: 0, signal: new AbortController().signal }) as never;
  const refOf = (s: string, name: string) => new RegExp(`\\[([0-9a-f]{4}\\.\\d+)\\] \\w+ "${name}"`).exec(s)?.[1] ?? "";
  const evalIn = async (expression: string) => (await linuxScreen.targetAt(B, expression))?.target as Record<string, unknown> | null;
  const title = async () => String((await evalIn("({ t: document.title })"))?.t ?? "");

  before(async () => {
    writeFileSync(path.join(workspaceOf(B), "links.html"), PAGE);
    await screen.wake(B, user.id);
    await docker(["exec", "-d", "-w", "/root/files", containerName(B), "python3", "-m", "http.server", "8062", "--bind", "127.0.0.1"]);
    await new Promise((r) => setTimeout(r, 800));
    const opened = await tool("browser_open").run({ url: "http://127.0.0.1:8062/links.html" }, ctx());
    assert.ok(!opened.isError, JSON.stringify(opened));
  });

  test("element_click refuses javascript:, data: and vbscript: links (spaces and case too); nothing runs", async () => {
    const s = String((await tool("element_snapshot").run({}, ctx())).content);
    for (const [name, scheme] of [["Run it", "javascript"], ["Spaced one", "javascript"], ["Raw data", "data"], ["Old script", "vbscript"]]) {
      const ref = refOf(s, name);
      assert.ok(ref, `${name} in:\n${s}`);
      const out = await tool("element_click").run({ ref }, ctx());
      assert.equal(out.isError, true, JSON.stringify(out));
      assert.match(String(out.content), new RegExp(`“${scheme}:” address.*Nothing was clicked`), JSON.stringify(out));
      assert.equal(await title(), "Links", `${name}: nothing ran`);
    }
    const fine = await tool("element_click").run({ ref: refOf(s, "Fine links list") }, ctx());
    assert.ok(!fine.isError, JSON.stringify(fine));
    assert.equal(await title(), "fine", "an ordinary link is still clicked");
  });

  test("screen_click at a javascript: link is refused (the link under the point, bound first); elsewhere it clicks", async () => {
    await evalIn("(document.title = 'Links', { ok: 1 })");
    const at = async (id: string) => {
      const p = await evalIn(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); const side = Math.max(0, (outerWidth - innerWidth) / 2); return { x: Math.round(screenX + side + r.left + r.width / 2), y: Math.round(screenY + Math.max(0, outerHeight - innerHeight - side) + r.top + r.height / 2) }; })()`);
      return { x: Number(p?.x), y: Number(p?.y) };
    };
    const click = async (id: string) => {
      const input: Record<string, unknown> = { ...(await at(id)) };
      await bindCall({ bot: bots.byId(B)!, user, thread: null } as never, { type: "tool_use", id: "c1", name: "screen_click", input } as never);
      return { input, out: await tool("screen_click").run(input, ctx()) };
    };
    const js = await click("js");
    assert.equal((js.input.seen_target as { unsafeLink?: string } | null)?.unsafeLink, "javascript", JSON.stringify(js.input));
    assert.equal(js.out.isError, true, JSON.stringify(js.out));
    assert.match(String(js.out.content), /never click such links/);
    assert.equal(await title(), "Links", "nothing ran");
    const ok = await click("ok");
    assert.equal((ok.input.seen_target as { label?: string } | null)?.label, "Fine links list", "the words under the point keep their letters (the s too)");
    assert.ok(!ok.out.isError, JSON.stringify(ok.out).slice(0, 400));
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await title(), "fine");
  });
}
