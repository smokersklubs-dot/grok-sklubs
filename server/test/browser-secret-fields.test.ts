import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { mustRun } from "./require-env.js";

// A secret typed in a page (a password, also once an "eye" shows it; a one-time code; a payment card) is never sent to
// the model: not in the element snapshot, the page read in words, "what changed" after an action, nor the read-back of
// typing. On a real bot computer (Docker and the desktop image); skipped when Docker is not running.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-sec-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.MAX_DESKTOPS = "4";
process.env.DEFAULT_MODEL = "demo:demo";

const { docker } = await import("../src/linux.js");
const dockerUp = (await docker(["info"], { timeoutMs: 8000 }).catch(() => ({ code: 1 }))).code === 0;
const skip = mustRun("docker", !dockerUp && "Docker is not running");

// Every secret is a distinct word, so a leak names its field.
const SECRETS: Record<string, string> = {
  pw: "Zq1-plain-password", eye: "Zq2-eye-after-look", eyeNamed: "Zq3-eye-before-look", cur: "Zq4-current-pw", fresh: "Zq5-new-pw",
  otp: "Zq6-481516", card: "4111111111111111", csc: "9137", masked: "Zq9-css-masked", framed: "Zq10-in-a-frame", crossSite: "Zq11-other-site",
  // S3: a field whose accessible NAME carries its own value (aria-labelledby pointing at itself), and a box whose label
  // embeds a secret field (the accessible-name rules put an embedded text field's value into the box's name).
  selfNamed: "Zq12-self-named", inLabel: "Zq13-in-a-label",
};
const TYPED = { pw: "Zt1-typed-password", eye: "Zt2-typed-shown", card: "5500005555555559", fill: "Zt4-filled-pw" };
const PAGE = `<!doctype html><html lang="en"><head><title>Sign in</title></head><body><h1>Sign in</h1><form>
<label>Email <input id="mail" type="email" value="lea@example.com"></label>
<label>Password <input id="pw" type="password" value="${SECRETS.pw}"></label>
<label>Second password <input id="eye" type="password" value="${SECRETS.eye}"></label>
<button type="button" onclick="document.getElementById('eye').type='text'; this.textContent='Hide it'">Show it</button>
<label>Third one <input id="f3" name="user_password" type="password" value="${SECRETS.eyeNamed}"></label>
<label>Old one <input id="f4" type="text" autocomplete="current-password" value="${SECRETS.cur}"></label>
<label>New one <input id="f5" type="text" autocomplete="section-a new-password" value="${SECRETS.fresh}"></label>
<label>Code by SMS <input id="f6" type="text" inputmode="numeric" autocomplete="one-time-code" value="${SECRETS.otp}"></label>
<label>Card <input id="f7" type="text" autocomplete="cc-number" value="${SECRETS.card}"></label>
<label>Cryptogram <input id="f8" type="tel" autocomplete="cc-csc" value="${SECRETS.csc}"></label>
<label>Dots <input id="f9" type="text" style="-webkit-text-security: disc" value="${SECRETS.masked}"></label>
<span id="sn">PIN for</span> <input id="f10" type="password" aria-labelledby="sn f10" value="${SECRETS.selfNamed}">
<span id="sn2">Code again</span> <input id="f11" type="text" autocomplete="one-time-code" aria-labelledby="sn2 f11" value="${SECRETS.selfNamed}">
<label><input id="keep" type="checkbox"> Keep code <input id="f12" type="text" autocomplete="one-time-code" value="${SECRETS.inLabel}"></label>
<label>City <input id="city" value="Lyon"></label>
<label>Name on card <input id="holder" autocomplete="cc-name" value="Lea Martin"></label>
<label>Note <textarea id="note">Ring twice</textarea></label>
</form><iframe src="inner.html" title="inner" width="400" height="80"></iframe>
<iframe src="http://localhost:8061/other.html" title="other" width="400" height="80"></iframe>
<script>document.getElementById('f3').type = 'text';</script></body></html>`;
const INNER = `<!doctype html><title>Inner</title><label>Frame password <input type="password" value="${SECRETS.framed}"></label>`;
// The same, from another site (localhost is not 127.0.0.1): the browser keeps it in its own process (screen-frames.ts).
const OTHER = `<!doctype html><title>Other</title><label>Other site code <input autocomplete="one-time-code" value="${SECRETS.crossSite}"></label>`;

const leaks = (s: string, extra: string[] = []) => [...Object.entries(SECRETS), ...extra.map((v) => ["typed", v] as [string, string])].filter(([, v]) => s.includes(v)).map(([k, v]) => `${k}=${v}`);
const whole = (o: unknown) => JSON.stringify(o);

if (!dockerUp) test("secret fields are never read (needs Docker)", { skip }, () => {});
else {
  const { initComputer, screen, workspaceOf } = await import("../src/computer.js");
  const { containerName, linuxScreen } = await import("../src/linux.js");
  const { builtinTools } = await import("../src/agent/tools.js");
  const { bots, users } = await import("../src/store.js");
  await initComputer();
  const user = users.create("sec@example.com", "Léa", "x", "en");
  const bot = bots.create(user.id, { name: "Discreet", autonomy: "balanced" });
  const B = bot.id;
  after(async () => { await linuxScreen.destroy(B).catch(() => {}); });
  const ROOT = "http://127.0.0.1:8061";
  const tool = (name: string) => builtinTools().find((t) => t.spec.name === name)!;
  const ctx = () => ({ bot: bots.byId(B)!, user, depth: 0, signal: new AbortController().signal }) as never;
  const refOf = (s: string, name: string) => new RegExp(`\\[([0-9a-f]{4}\\.\\d+)\\] \\w+ "${name}"`).exec(s)?.[1] ?? "";
  const lineOf = (s: string, name: string) => s.split("\n").find((l) => new RegExp(`\\] \\w+ "${name}"`).test(l)) ?? "";
  const evalIn = async (expression: string) => (await linuxScreen.targetAt(B, expression))?.target as Record<string, unknown> | null;
  const typedSoFar: string[] = [];
  const clean = (o: unknown, what: string) => assert.deepEqual(leaks(whole(o), typedSoFar), [], `${what} must not carry a secret:\n${whole(o).slice(0, 3000)}`);

  before(async () => {
    writeFileSync(path.join(workspaceOf(B), "login.html"), PAGE);
    writeFileSync(path.join(workspaceOf(B), "inner.html"), INNER);
    writeFileSync(path.join(workspaceOf(B), "other.html"), OTHER);
    await screen.wake(B, user.id);
    await docker(["exec", "-d", "-w", "/root/files", containerName(B), "python3", "-m", "http.server", "8061", "--bind", "127.0.0.1"]);
    await new Promise((r) => setTimeout(r, 800));
  });

  test("the page really holds the secrets (so their absence below means something)", async () => {
    const opened = await tool("browser_open").run({ url: `${ROOT}/login.html` }, ctx());
    assert.ok(!opened.isError, whole(opened));
    const held = await evalIn("({ v: [...document.querySelectorAll('input')].map((i) => i.value).join('|'), f3: document.getElementById('f3').type })");
    for (const k of Object.keys(SECRETS).filter((k) => k !== "framed" && k !== "crossSite")) assert.ok(String(held?.v).includes(SECRETS[k]), `${k} is in the page`);
    assert.equal(held?.f3, "text", "the third field was a password and is shown as text before any look");
    clean(opened, "browser_open");
  });

  test("element_snapshot and page_read: no secret value; such a field says it is filled, others keep their value", async () => {
    const snap = await tool("element_snapshot").run({}, ctx());
    const s = String(snap.content);
    clean(snap, "element_snapshot");
    assert.match(lineOf(s, "Password"), /value="\(secret, hidden: 18 characters\)"/, s);
    for (const n of ["Second password", "Third one", "Old one", "New one", "Code by SMS", "Card", "Cryptogram", "Dots", "Frame password", "Other site code"]) assert.match(lineOf(s, n), /value="\(secret, hidden: \d+ characters\)"/, `${n}:\n${s}`);
    assert.match(lineOf(s, "Card"), /hidden: 16 characters/);
    // S3: the name keeps its words, the secret in it is replaced (and the reference still works below).
    assert.match(s, /"PIN for (\(hidden\)|•+)"/, s);
    assert.match(s, /"Code again (\(hidden\)|•+)"/, s);
    assert.match(lineOf(s, "Other site code"), /in frame: localhost.*another site/, "read through the other site's own frame target");
    assert.match(lineOf(s, "Email"), /value="lea@example\.com"/, "an ordinary field is unchanged");
    assert.match(lineOf(s, "City"), /value="Lyon"/);
    assert.match(lineOf(s, "Name on card"), /value="Lea Martin"/);
    assert.match(lineOf(s, "Note"), /value="Ring twice"/);
    clean(await tool("page_read").run({}, ctx()), "page_read");
    clean(await tool("element_snapshot").run({ picture: false }, ctx()), "second element_snapshot");
  });

  test("the eye: a password shown as text stays hidden, in what changed and in later snapshots", async () => {
    const s = String((await tool("element_snapshot").run({}, ctx())).content);
    const clicked = await tool("element_click").run({ ref: refOf(s, "Show it") }, ctx());
    assert.ok(!clicked.isError, whole(clicked));
    assert.equal((await evalIn("({ t: document.getElementById('eye').type })"))?.t, "text", "the eye worked");
    clean(clicked, "element_click on the eye");
    const again = await tool("element_snapshot").run({}, ctx());
    clean(again, "element_snapshot after the eye");
    assert.match(lineOf(String(again.content), "Second password"), /value="\(secret, hidden: 18 characters\)"/);
  });

  test("typing is read back without the value for a secret field; an ordinary field is still read back", async () => {
    const s = String((await tool("element_snapshot").run({}, ctx())).content);
    // What the model itself typed is in its own call; the answer must not repeat it, nor what was there before.
    for (const [name, value] of [["Password", TYPED.pw], ["Second password", TYPED.eye], ["Card", TYPED.card]] as const) {
      typedSoFar.push(value);
      const out = await tool("element_type").run({ ref: refOf(s, name), text: value, clear: true }, ctx());
      assert.ok(!out.isError, whole(out));
      clean(out, `element_type into ${name}`);
      assert.match(whole(out), /verified/, `${name}: still verified (${whole(out)})`);
      assert.doesNotMatch(whole(out), /NOT verified/, whole(out));
    }
    assert.equal((await evalIn("({ v: document.getElementById('pw').value })"))?.v, TYPED.pw, "the typing really went in");
    const city = await tool("element_type").run({ ref: refOf(s, "City"), text: "Nantes", clear: true }, ctx());
    assert.match(whole(city), /the field now reads “Nantes”/);
    typedSoFar.push(TYPED.fill);
    const filled = await tool("element_fill").run({ fields: [{ ref: refOf(s, "Third one"), value: TYPED.fill }, { ref: refOf(s, "Email"), value: "zoe@example.com" }] }, ctx());
    assert.ok(!filled.isError, whole(filled));
    clean(filled, "element_fill");
    clean(await tool("element_snapshot").run({}, ctx()), "element_snapshot after typing");
    clean(await tool("browser_wait").run({ text: "Sign in", timeout: 2 }, ctx()), "browser_wait");
  });

  test("S3: a field named by its own value keeps a working reference, and typing into it shows no secret", async () => {
    const s = String((await tool("element_snapshot").run({}, ctx())).content);
    const ref = /\[([0-9a-f]{4}\.\d+)\] \w+ "PIN for /.exec(s)?.[1] ?? "";
    assert.ok(ref, s);
    typedSoFar.push("Zt5-self-named-typed");
    const out = await tool("element_type").run({ ref, text: "Zt5-self-named-typed", clear: true }, ctx());
    assert.ok(!out.isError, whole(out));
    assert.doesNotMatch(whole(out), /stale|no longer on the page|that element changed/i, whole(out));
    clean(out, "element_type into a self-named field");
    const box = /\[([0-9a-f]{4}\.\d+)\] checkbox "([^"]*)"/.exec(s);
    assert.ok(box && box[2].includes("Keep code"), s);
    const ticked = await tool("element_click").run({ ref: box![1] }, ctx());
    assert.ok(!ticked.isError, whole(ticked));
    clean(ticked, "a click on a box whose label embeds a secret");
  });
}
