import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// P0-1 — the whole owner flow of the workshop, end to end, through a real turn: the owner asks for an app → the model
// calls artifact_create → the artifact is private, stored (pages, page_files, page_versions) and opens in the side panel
// (row.page.open) → its button works in Chromium inside the panel's sandbox → a change asked from the panel reaches the
// model with artifact_update → only the files concerned change, one new version → restoring version 1 makes version 3
// identical to version 1 → it is still reachable after a new conversation (list, versions, /?artifact=) → another account
// gets 404 everywhere → nothing of the platform's secrets is in what the artifact receives. LOCAL DATA: fresh DATA_DIR.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-p0-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "p0script:p0-1";
process.env.PAGE_CHECK = "0";
process.env.TOOL_SEARCH = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { registerProvider } = await import("../src/llm/index.js");
const { api, site } = await import("../src/routes.js");
const { bots, pages } = await import("../src/store.js");
const { isBusy } = await import("../src/agent/loop.js");
const pf = await import("../src/pagefiles.js");
import type { TurnRequest, TurnResult, ContentBlock } from "../src/llm/types.js";
import { chromiumMissing, mustRun } from "./require-env.js";

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Compteur</title><link rel="stylesheet" href="style.css"></head><body><h1>Compteur</h1><button id="plus" type="button">+1</button> <output id="n">0</output><script src="app.js"></script></body></html>`;
const FILES = [{ path: "style.css", content: "body{font:16px system-ui}button:focus-visible{outline:2px solid}" }, { path: "app.js", content: "let n=0;document.getElementById('plus').onclick=()=>{n+=1;document.getElementById('n').textContent=String(n)};" }];
const seenTools: string[][] = [];
// The model: asked for a counter, it creates it; asked to revise (the panel's instruction names the artifact and its
// version), it changes app.js only, with artifact_update.
registerProvider({
  id: "p0script", label: "P0 script", models: ["p0-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seenTools.push((req.tools ?? []).map((t) => t.name));
    const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
    const last = req.messages[req.messages.length - 1];
    const blocks = (Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }]) as ContentBlock[];
    const said = blocks.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    const use = (name: string, input: Record<string, unknown>): TurnResult => ({ content: [{ type: "tool_use", id: `call_${Date.now()}`, name, input }], stopReason: "tool_use", model: "p0-1", usage });
    const revise = /Revise the open artifact (artifact-[A-Za-z0-9_-]+) from version (\d+)[\s\S]*artifact_update/.exec(said);
    if (revise) return use("artifact_update", { name: revise[1], version: Number(revise[2]), changes: [{ path: "app.js", edits: [{ find: "n+=1", replace: "n+=2" }] }] });
    if (/compteur/i.test(said) && !blocks.some((b) => b.type === "tool_result")) return use("artifact_create", { title: "Compteur", html: HTML, files: FILES });
    req.onText?.("C'est prêt.");
    return { content: [{ type: "text", text: "C'est prêt." }], stopReason: "end", model: "p0-1", usage };
  },
});
function client() {
  let cookie = "";
  const go = async (app: typeof api | typeof site, method: string, url: string, body?: unknown, withCookie = true) => {
    const res = await app.request(url, { method, redirect: "manual", headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(cookie && withCookie ? { cookie } : {}) }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set && set.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  return { api: (m: string, u: string, b?: unknown) => go(api, m, u, b), site: (u: string, c = true) => go(site, "GET", u, undefined, c), get cookie() { return cookie; } };
}
const A = client(), B = client();
const until = async (what: string, ok: () => boolean, ms = 30_000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 50)); } };
const require = createRequire(import.meta.url);
let chromium: { launch(o: Record<string, unknown>): Promise<any> } | null = null;
try { chromium = (require("playwright") as { chromium: typeof chromium }).chromium; } catch { /* no browser */ }

test("P0-1: the owner's whole flow, end to end", async () => {
  const a = (await A.api("POST", "/auth/signup", { email: "a@example.com", name: "Alice", password: "mot-de-passe-test", locale: "fr", acceptTerms: true })).json.user.id;
  await B.api("POST", "/auth/signup", { email: "b@example.com", name: "Bob", password: "mot-de-passe-test", acceptTerms: true });
  const bot = bots.list(a).find((x) => x.kind === "agent")!;
  // 1. The owner asks for an app; the model calls the creation tool.
  assert.equal((await A.api("POST", `/bots/${bot.id}/messages`, { text: "Fais-moi un compteur avec un bouton +1" })).status, 200);
  await until("the artifact", () => pages.list(a, "").some((p) => p.title === "Compteur"));
  await until("the end of the turn", () => !isBusy(bot.id));
  assert.ok(seenTools[0].includes("artifact_create") && seenTools[0].includes("artifact_update"), "the model is offered both tools");
  const page = pages.list(a, "https://bots.example.test").find((p) => p.title === "Compteur")!;
  assert.equal(page.visibility, "private");
  assert.ok(page.path.startsWith("artifacts/artifact-"));
  assert.deepEqual(pf.pageFiles.names(bot.id, page.path), ["app.js", "style.css"]);
  assert.equal(pf.pageVersions.list(bot.id, page.path).length, 1);
  // 2. It opens by itself in the side panel: the chat row carries the page, marked to open.
  const listed = await A.api("GET", `/bots/${bot.id}/rows?limit=50`);
  assert.equal(listed.status, 200, listed.text);
  const rowsText = listed.text;
  assert.match(rowsText, new RegExp(`"page":\\{"token":"${page.token}","title":"Compteur","open":true\\}`), "the chat row opens the panel");
  // 3. Its interactions work, in Chromium, inside the panel's sandbox.
  const v1 = (await A.api("GET", `/pages/${page.token}/versions`)).json.versions[0];
  if (!chromium || chromiumMissing()) mustRun("browser", chromiumMissing() || "Playwright is not installed"); // CI: the Chromium part must run (require-env.ts)
  if (chromium && !chromiumMissing()) {
    const browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage"] });
    try {
      const p = await browser.newPage();
      const signed = (await A.site(`/p/${page.token}`)).headers.get("location")!;
      const assets = new Map<string, { body: string; headers: Record<string, string> }>();
      for (const f of ["", "app.js", "style.css"]) { const r = await A.site(signed + f, false); assets.set(f, { body: r.text, headers: Object.fromEntries(r.headers) }); }
      await p.route("https://bots.example.test/**", (route: any) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/panel") return route.fulfill({ status: 200, contentType: "text/html", body: `<iframe id="art" src="${signed}" sandbox="allow-scripts allow-forms"></iframe>` });
        const f = assets.get(u.pathname.slice(signed.length));
        return f ? route.fulfill({ status: 200, headers: f.headers, body: f.body }) : route.fulfill({ status: 404, body: "" });
      });
      await p.goto("https://bots.example.test/panel");
      const frame = await (await p.waitForSelector("#art")).contentFrame();
      await frame.click("#plus");
      assert.equal(await frame.textContent("#n"), "1", "one click → 1");
    } finally { await browser.close(); }
  }
  // 4. A change asked from the panel (its version given) → artifact_update → only app.js changes, in one version.
  const cssBefore = pf.pageFiles.get(bot.id, page.path, "style.css");
  const htmlBefore = pf.pageVersions.latestHtml(bot.id, page.path);
  assert.equal((await A.api("POST", `/bots/${bot.id}/messages`, { text: "Fais +2 à chaque clic", artifact: page.token, artifactVersion: v1.id + 1 })).status, 409, "a stale panel is refused");
  assert.equal((await A.api("POST", `/bots/${bot.id}/messages`, { text: "Fais +2 à chaque clic", artifact: page.token, artifactVersion: v1.id })).status, 200);
  await until("version 2", () => pf.pageVersions.list(bot.id, page.path).length === 2);
  await until("the end of the turn", () => !isBusy(bot.id));
  const v = pf.pageVersions.list(bot.id, page.path);
  assert.equal(v[0].note, "edited app.js");
  assert.equal(v[0].author, "bot");
  assert.match(pf.pageFiles.get(bot.id, page.path, "app.js")!, /n\+=2/);
  assert.equal(pf.pageFiles.get(bot.id, page.path, "style.css"), cssBefore, "style.css untouched");
  assert.equal(pf.pageVersions.latestHtml(bot.id, page.path), htmlBefore, "the HTML untouched");
  // 5. Restore version 1 → version 3, identical to version 1.
  assert.equal((await A.api("POST", `/pages/${page.token}/versions/${v1.id}/restore`)).status, 200);
  const all = pf.pageVersions.list(bot.id, page.path);
  assert.equal(all.length, 3);
  const one = pf.pageVersions.get(bot.id, page.path, v1.id)!, three = pf.pageVersions.get(bot.id, page.path, all[0].id)!;
  assert.equal(three.html, one.html);
  assert.deepEqual(three.files, one.files);
  assert.equal(all[0].author, "owner");
  // 6. After a new conversation it is still there: in Settings → Pages (marked artifact), its versions, /?artifact=.
  assert.equal((await A.api("POST", `/bots/${bot.id}/reset`)).status, 200, "a new conversation");
  const list = (await A.api("GET", "/pages")).json.pages;
  assert.equal(list.find((p: any) => p.token === page.token)?.artifact, true);
  const reopened = await A.api("GET", `/pages/${page.token}/versions`);
  assert.equal(reopened.status, 200);
  assert.equal(reopened.json.botId, bot.id, "what /?artifact=<token> needs to reopen it (App.tsx)");
  // 7. Another account: 404 everywhere.
  for (const [m, u] of [["GET", `/pages/${page.token}/versions`], ["GET", `/pages/${page.token}/export?format=zip`], ["GET", `/pages/${page.token}/links`], ["POST", `/pages/${page.token}/versions/${v1.id}/restore`], ["POST", `/pages/${page.token}/library-version`]] as const)
    assert.equal((await B.api(m, u)).status, 404, `${m} ${u}`);
  assert.equal((await B.site(`/p/${page.token}`)).status, 404);
  assert.equal((await B.api("POST", `/bots/${bot.id}/messages`, { text: "x", artifact: page.token, artifactVersion: v1.id })).status, 404);
  // 8. Nothing of the platform's secrets in what the artifact gets.
  const signed = (await A.site(`/p/${page.token}`)).headers.get("location")!;
  const served = [(await A.site(signed, false)).text, (await A.site(signed + "app.js", false)).text, (await A.site(signed + "style.css", false)).text].join("\n");
  for (const secret of [process.env.SESSION_SECRET!, A.cookie.split("=")[1], "a@example.com", a]) assert.ok(!served.includes(secret));
});
