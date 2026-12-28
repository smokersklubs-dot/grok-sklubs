import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { mustRun } from "./require-env.mjs";
import { SERVICE_WORKER_URL } from "../src/lib/serviceWorker.ts";

test("the service worker URL changes with the actual script, including on an existing installation", () => {
  const digest = createHash("sha256").update(readFileSync(new URL("../public/sw.js", import.meta.url))).digest("hex");
  assert.equal(SERVICE_WORKER_URL, "/sw.js?v=" + digest.slice(0, 12));
});

test("the shell cache bypasses the availability index and loops but still handles portraits", async () => {
  const handlers = {};
  const origin = "https://preview.example";
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    URL, self: { location: { origin }, addEventListener: (type, cb) => { handlers[type] = cb; } },
    caches: { match: async () => "cached" }, fetch: async () => ({ ok: false }),
  });
  const dispatch = path => {
    let response;
    handlers.fetch({ request: { url: origin + path, method: "GET" }, respondWith: value => { response = value; } });
    return response;
  };
  assert.equal(dispatch("/companions/animations.json?ids=poire-charbon"), undefined);
  assert.equal(dispatch("/companions/anim/96/poire-charbon-idle.webp"), undefined);
  assert.equal(dispatch("/companions/anim/256/poire-charbon-joy.webp"), undefined);
  assert.equal(dispatch("/companions/anim/96/poire-charbon-idle.webp?v=0c48ad57f4a6"), undefined);
  assert.equal(await dispatch("/companions/96/poire-charbon.webp"), "cached");
});

test("an interactive companion retries an empty index once, sharing requests and cancelling on unmount", async t => {
  let browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
  } catch (e) {
    return t.skip(mustRun("SKLUBOT_REQUIRE_BROWSER", String(e.message).split("\n")[0]));
  }
  t.after(() => browser.close());
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "error", server: { port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  // Mount two views of the same active ID, a persistent failure, a preview and a disappearing view.
  const html = await server.transformIndexHtml("/recovery.html", `<div id="root"></div><script type="module">
    import { createElement } from "react";
    import { createRoot } from "react-dom/client";
    import { CompanionImg } from "/src/components/character/companion.tsx";
    const root = createRoot(document.querySelector("#root"));
    const render = ids => root.render(ids.map((id, i) => createElement(CompanionImg, {
      id, key: i, alt: id, size: 64, mood: id === "boule-violet" ? "talk" : "idle",
      interactive: id !== "poire-nuit" && id !== "boule-violet",
    })));
    const ids = ["coeur-menthe", "coeur-menthe", "poire-charbon", "poire-nuit", "boule-violet", "boule-violet"];
    render([...ids, "poire-perle"]);
    window.removeLast = () => render(ids);
  </script>`);
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  const counts = {}, errors = [], loops = [], versions = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {
    if (r.url().includes("/companions/anim/")) loops.push(new URL(r.url()));
  });
  await page.route("**/recovery.html", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.route("**/companions/animations.json?*", route => {
    const params = new URL(route.request().url()).searchParams;
    versions.push(params.get("v"));
    const ids = params.get("ids").split(",");
    const json = {};
    for (const id of ids) {
      counts[id] = (counts[id] ?? 0) + 1;
      json[id] = id === "coeur-menthe" && counts[id] === 2 ? ["idle"] : [];
      // The local idle loop is ready before the archive discovery completes for a full-screen call.
      if (id === "boule-violet") json[id] = counts[id] === 1 ? ["idle"] : ["idle", "talk"];
    }
    return route.fulfill({ json });
  });
  await page.goto(server.resolvedUrls.local[0] + "recovery.html", { waitUntil: "networkidle" });
  assert.equal(counts["poire-perle"], 1);
  await page.evaluate(() => window.removeLast());
  await page.waitForFunction(() => [...document.images].filter(img =>
    img.currentSrc && new URL(img.currentSrc).pathname.endsWith("/coeur-menthe-idle.webp") && img.complete && img.naturalWidth > 0
  ).length === 2, null, { timeout: 10_000 });
  // Wait beyond the next retry interval to detect accidental polling.
  await page.waitForTimeout(3_500);
  assert.deepEqual(counts, { "coeur-menthe": 2, "poire-charbon": 2, "poire-nuit": 1, "poire-perle": 1, "boule-violet": 2 });
  assert.equal(await page.evaluate(() => [...document.images].filter(img =>
    img.currentSrc && new URL(img.currentSrc).pathname.endsWith("/boule-violet-talk.webp") && img.complete && img.naturalWidth > 0
  ).length), 2);
  assert.ok(versions.length && versions.every(v => v === "0c48ad57f4a6"));
  assert.ok(loops.length && loops.every(url => /\/(coeur-menthe-idle|boule-violet-talk)\.webp$/.test(url.pathname) && url.search === "?v=0c48ad57f4a6"));
  assert.deepEqual(errors, []);
});
