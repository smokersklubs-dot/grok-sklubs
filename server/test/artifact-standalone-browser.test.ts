import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { mustRun } from "./require-env.js";

/**
 * ART-14 in a real Chromium: an exported creation opened from a file (file://) or a plain web server keeps its data in
 * that browser (reload, revisions, conflicts), ask() is unavailable, two apps do not see each other's entries, and the
 * failures of the browser storage are named. Only the entries are fictitious.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art14-browser-"));
const { forExport, standaloneAppId } = await import("../src/artifacts/standalone-runtime.js");
const { standaloneHtml } = await import("../src/pageextras.js");
const { compileReactArtifact } = await import("../src/reactartifact-compiler.js");
const { artifactTemplate } = await import("../../web/src/lib/artifactTemplates.ts");

const require = createRequire(import.meta.url);
let chromium: any;
try { chromium = require("playwright").chromium; } catch { /* guarded below */ }
const executablePath = process.env.ARTIFACT_TEST_CHROMIUM || chromium?.executablePath();
const available = chromium && executablePath && existsSync(executablePath);
const skip = mustRun("browser", !available && "Chromium not installed");

const dir = mkdtempSync(path.join(tmpdir(), "sklubot-art14-files-"));
const app = (name: string) => forExport(`<!doctype html><html><body><h1>${name}</h1></body></html>`, { botId: "bot-test", path: `artifacts/${name}.html` });

/** tsx keeps function names with a `__name` helper that page.evaluate does not carry into the page. */
async function context(browser: any) {
  const c = await browser.newContext();
  await c.addInitScript({ content: "globalThis.__name=function(f){return f}" });
  return c;
}

/** Runs every call of the API against the page and returns plain results ({error} when a promise rejects). */
async function exercise(page: any) {
  return page.evaluate(async () => {
    const s = (window as any).sklubot;
    const t = async (p: Promise<unknown>) => { try { return await p; } catch (e) { return { error: (e as Error).message }; } };
    const quotes = s.records("quotes");
    const out: Record<string, unknown> = { standalone: s.standalone, frozen: Object.isFrozen(s) };
    out.a = await t(quotes.create({ client: "Client Alpha (fictif)", total: 120, paid: false }));
    out.b = await t(quotes.create({ client: "Client Bêta (fictif)", total: 850, paid: true }, "beta"));
    out.again = await t(quotes.create({ client: "écrase" }, "beta"));
    out.badCollection = await t(s.records("1bad").list());
    out.tooBig = await t(quotes.create({ text: "x".repeat(70000) }));
    out.search = await t(quotes.list({ q: "ALPHA" }));
    out.paid = await t(quotes.list({ where: { paid: true } }));
    out.paidText = await t(quotes.list({ where: { paid: "true", total: "850" } }));
    out.page = await t(quotes.list({ limit: 1, offset: 1 }));
    out.save = await t(s.save({ settings: { tva: 20 } }, 0));
    out.staleSave = await t(s.save({ settings: { tva: 5 } }, 0));
    out.ask = await t(s.ask("Résume"));
    out.connect = await t(s.connect("Demo", "Liste"));
    out.device = [await t(s.notify("A", "B")), await t(s.copy("x")), await t(s.saveFile("a.txt", "x")), await t(s.openFile())];
    const stop = s.onChange(() => { out.changed = true; });
    out.onChange = typeof stop;
    stop();
    return out;
  });
}

test("ART-14: an exported app keeps its entries in the browser, offline, from a file and from a web server", { skip }, async () => {
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-gpu"] });
  const server = createServer((req, res) => {
    const name = (req.url ?? "/").replace(/^\/+|\.html$/g, "") || "carnet";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(app(name));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const file = path.join(dir, "carnet.html");
    writeFileSync(file, app("carnet"));
    const port = (server.address() as { port: number }).port;
    for (const url of [pathToFileURL(file).href, `http://127.0.0.1:${port}/carnet.html`]) {
      const ctx = await context(browser);
      const page = await ctx.newPage();
      const failures: string[] = [];
      page.on("pageerror", (e: Error) => failures.push(e.message));
      // Offline: nothing but the file itself may load.
      await page.route("**/*", (route: any) => (route.request().url() === url ? route.continue() : route.abort()));
      await page.goto(url);
      const r = await exercise(page);
      assert.equal(r.standalone, true, url);
      assert.equal(r.frozen, true);
      assert.equal((r.a as any).revision, 1);
      assert.match((r.a as any).id, /^[A-Za-z0-9_-]{16}$/);
      assert.deepEqual(r.b, { id: "beta", revision: 1, value: { client: "Client Bêta (fictif)", total: 850, paid: true } });
      assert.deepEqual(r.again, { error: "conflict" }, "an existing id is never overwritten");
      assert.deepEqual(r.badCollection, { error: "invalid" });
      assert.deepEqual(r.tooBig, { error: "quota" }, "64 KiB per entry");
      assert.equal((r.search as any).total, 1);
      assert.equal((r.search as any).records[0].value.client, "Client Alpha (fictif)");
      assert.deepEqual((r.paid as any).records.map((x: any) => x.id), ["beta"]);
      assert.deepEqual((r.paidText as any).records.map((x: any) => x.id), ["beta"], "filters sent as text, like the workshop");
      assert.equal((r.page as any).records.length, 1);
      assert.equal((r.page as any).total, 2);
      assert.equal((r.page as any).hasMore, false);
      assert.deepEqual(r.save, { revision: 1, value: { settings: { tva: 20 } } });
      assert.deepEqual(r.staleSave, { error: "conflict" });
      assert.deepEqual(r.ask, { error: "unavailable" });
      assert.deepEqual(r.connect, { error: "unavailable" });
      assert.deepEqual(r.device, Array(4).fill({ error: "unavailable" }));
      assert.equal(r.onChange, "function", "onChange returns an unsubscribe function, so a live-sync app still starts offline");
      assert.equal(r.changed, undefined);

      await page.reload();
      const after = await page.evaluate(async () => {
        const s = (window as any).sklubot, quotes = s.records("quotes");
        const t = async (p: Promise<unknown>) => { try { return await p; } catch (e) { return { error: (e as Error).message }; } };
        const list = await quotes.list();
        const out: Record<string, unknown> = { list, load: await s.load() };
        out.staleUpdate = await t(quotes.update("beta", { client: "Client Bêta (fictif)", total: 900, paid: true }, 0));
        out.update = await t(quotes.update("beta", { client: "Client Bêta (fictif)", total: 900, paid: true }, 1));
        out.order = (await quotes.list()).records.map((x: any) => x.id)[0];
        out.staleRemove = await t(quotes.remove("beta", 1));
        out.missing = await t(quotes.get("nope"));
        out.backup = await s.exportData();
        out.remove = await t(quotes.remove("beta", 2));
        out.count = (await quotes.list()).total;
        out.clear = await t(s.save(null, 1));
        localStorage.clear();
        out.empty = (await quotes.list()).total;
        out.restore = await t(s.importData(out.backup));
        out.restored = (await quotes.list()).records.map((x: any) => [x.id, x.revision]);
        out.loadRestored = await s.load();
        out.twice = await t(s.importData(out.backup));
        return out;
      });
      assert.equal((after.list as any).total, 2, "entries found again after a reload");
      assert.deepEqual(after.load, { revision: 1, value: { settings: { tva: 20 } } });
      assert.deepEqual(after.staleUpdate, { error: "conflict" }, "a stale revision is refused");
      assert.equal((after.update as any).revision, 2);
      assert.equal(after.order, "beta", "most recently changed first");
      assert.deepEqual(after.staleRemove, { error: "conflict" });
      assert.deepEqual(after.missing, { error: "missing" });
      assert.equal((after.backup as any).format, "sklubot-standalone-1");
      assert.equal((after.backup as any).collections.personal.quotes.length, 2);
      assert.deepEqual(after.remove, { ok: true });
      assert.equal(after.count, 1);
      assert.deepEqual(after.clear, { revision: 2, value: null }, "null clears");
      assert.equal(after.empty, 0);
      assert.deepEqual(after.restore, { added: 3, skipped: 0 });
      assert.equal((after.restored as any[]).length, 2);
      assert.deepEqual(after.loadRestored, { revision: 1, value: { settings: { tva: 20 } } });
      assert.deepEqual(after.twice, { added: 0, skipped: 3 }, "an import never overwrites");

      // A second exported app in the same browser storage (same folder or server) sees nothing of the first.
      const second = url.replace("carnet.html", "agenda.html");
      if (url.startsWith("file:")) writeFileSync(path.join(dir, "agenda.html"), app("agenda"));
      await page.unroute("**/*");
      await page.goto(second);
      assert.equal(await page.evaluate(async () => (await (window as any).sklubot.records("quotes").list()).total), 0);
      assert.deepEqual(failures, []);
      await ctx.close();
    }
    assert.notEqual(standaloneAppId("bot-test", "artifacts/carnet.html"), standaloneAppId("bot-test", "artifacts/agenda.html"));
  } finally {
    server.close();
    await browser.close();
  }
});

test("ART-14: a full or blocked browser storage is reported, nothing half-written", { skip }, async () => {
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-gpu"] });
  try {
    const file = path.join(dir, "plein.html");
    writeFileSync(file, app("plein"));
    const full = await context(browser);
    await full.addInitScript(() => {
      Storage.prototype.setItem = function () { throw new DOMException("full", "QuotaExceededError"); };
    });
    const page = await full.newPage();
    await page.goto(pathToFileURL(file).href);
    const r = await page.evaluate(async () => {
      const s = (window as any).sklubot;
      const t = async (p: Promise<unknown>) => { try { return await p; } catch (e) { return { error: (e as Error).message }; } };
      return { save: await t(s.save({ a: 1 }, 0)), create: await t(s.records("notes").create({ a: 1 })), load: await s.load(), count: localStorage.length };
    });
    assert.deepEqual(r, { save: { error: "storage-full" }, create: { error: "storage-full" }, load: { revision: 0, value: null }, count: 0 });
    await full.close();

    const blocked = await context(browser);
    await blocked.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } });
    });
    const p2 = await blocked.newPage();
    await p2.goto(pathToFileURL(file).href);
    const b = await p2.evaluate(async () => {
      const s = (window as any).sklubot;
      const t = async (p: Promise<unknown>) => { try { return await p; } catch (e) { return { error: (e as Error).message }; } };
      return { load: await t(s.load()), list: await t(s.records("notes").list()) };
    });
    assert.deepEqual(b, { load: { error: "storage-unavailable" }, list: { error: "storage-unavailable" } });
    await blocked.close();
  } finally { await browser.close(); }
});

test("ART-14: the workshop's task board starter, exported as one file, saves and loads again after a reload", { skip }, async () => {
  const project = await compileReactArtifact(artifactTemplate("task-board"), "Tasks");
  const html = forExport(standaloneHtml(project.html, project.files.map((f) => ({ file: f.path, content: f.content }))), { botId: "bot-test", path: "artifacts/tasks.html" });
  const file = path.join(dir, "tasks.html");
  writeFileSync(file, html);
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-gpu"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    const failures: string[] = [];
    page.on("pageerror", (e: Error) => failures.push(e.message));
    const url = pathToFileURL(file).href;
    await page.route("**/*", (route: any) => (route.request().url() === url ? route.continue() : route.abort()));
    await page.goto(url);
    await page.getByLabel("Task", { exact: true }).fill("papier");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Saved · personal · 1").waitFor();
    await page.reload();
    assert.equal(await page.getByText("papier").count(), 0);
    await page.getByRole("button", { name: "Load & replace" }).click();
    await page.getByText("papier").waitFor();
    await page.getByText("Loaded · personal · 1").waitFor();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Saved · personal · 2").waitFor();
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});
