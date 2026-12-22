// Deleting a file of a bot's library: the question names the file and leaves its name readable, « Annuler » puts the
// file back where it was, even when it was the only one of its folder, and a file too big for a copy is said to be gone
// for good. The real component and style sheets in Chromium, on a phone and on a computer.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/library-delete.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

const html = (width) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root" style="width:${width}px"></div><script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import { LibraryTab } from "/src/components/DetailsPanel.tsx";
import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/shell.css"; import "/src/styles/panels.css"; import "/src/styles/adaptive.css"; import "/src/styles/atelier.css";
import { useStore } from "/src/store.ts"; import { localeReady } from "/src/i18n/index.ts";
await localeReady; useStore.setState({ locale: "fr" });
createRoot(document.getElementById("root")).render(React.createElement(LibraryTab, { bot: { id: "b1", name: "Juno" } }));
</script></body></html>`;

const MB = 1024 * 1024;
const FACTURE = "facture-electricite-decembre-2026.pdf";
/** A library held in memory, answering like server/src/botfileops.ts. */
async function open(width, panel) {
  const files = new Map([[`uploads/${FACTURE}`, 1000], ["uploads/film.mp4", 21 * MB], ["uploads/limite.bin", 20 * MB], ["seul/unique.txt", 4]]);
  const kept = new Map(), asked = [];
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR" });
  page.setDefaultTimeout(8000);
  const body = await server.transformIndexHtml("/library-delete.html", html(panel));
  await page.route("**/library-delete.html", (r) => r.fulfill({ contentType: "text/html", body }));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url()), body = r.request().postDataJSON?.() ?? null;
    const json = (value, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (url.pathname === "/api/bots/b1/files") {
      const at = url.searchParams.get("path") ?? "", out = new Map();
      if (!at) for (const dir of ["uploads", "seul"]) out.set(dir, { name: dir, dir: true, size: 0, modifiedAt: Date.now() });
      for (const [rel, size] of files) if (at && rel.startsWith(`${at}/`)) out.set(rel, { name: rel.slice(at.length + 1), dir: false, size, modifiedAt: Date.now() });
      return json({ entries: [...out.values()] });
    }
    if (url.pathname === "/api/bots/b1/files/delete") {
      const id = files.get(body.path) > 20 * MB ? null : `v-${kept.size}`;
      asked.push(["delete", body.path]); if (id) kept.set(id, [body.path, files.get(body.path)]);
      files.delete(body.path);
      return json({ kept: id });
    }
    if (url.pathname === "/api/bots/b1/files/versions/restore") {
      asked.push(["restore", body.path, body.id]);
      const [rel, size] = kept.get(body.id) ?? [];
      if (rel !== body.path) return json({ error: "That version does not exist." }, 404);
      files.set(rel, size); return json({ ok: true });
    }
    return json({ error: "x" }, 404);
  });
  await page.goto(`${base}library-delete.html`);
  await page.locator(".list-row-btn").first().waitFor({ timeout: 45_000 }); // the first page load compiles the sources
  return { page, files, asked };
}
const names = (page) => page.locator(".lib-row .list-row-title").allTextContents();
const folder = async (page, name) => { await page.locator(".list-row-btn", { hasText: name }).click(); await page.locator(".crumbs", { hasText: name }).waitFor(); await page.locator(".lib-row", { hasText: "." }).first().waitFor(); };

for (const [where, width, panel] of [["phone", 390, 334], ["computer", 1320, 296]]) {
  test(`${where}: the question leaves the file's name readable and says it; « Annuler » puts the file back`, { skip, timeout: 120_000 }, async () => {
    const { page, files, asked } = await open(width, panel);
    await folder(page, "uploads");
    const row = page.locator(".lib-row", { hasText: FACTURE });
    const before = await row.locator(".list-row-text").evaluate((e) => e.clientWidth);
    await row.getByRole("button", { name: `Supprimer ${FACTURE}` }).click();
    const ask = row.locator(".lib-del.is-armed");
    assert.match(await ask.innerText(), new RegExp(`Supprimer « ${FACTURE.replace(/\./g, "\\.")} »`), "the question names the file");
    assert.match(await ask.innerText(), /annuler/i);
    const text = await row.locator(".list-row-text").evaluate((e) => e.clientWidth);
    assert(text >= before - 1, `the name keeps its room while the question is asked (${text}px, ${before}px before)`);
    const [nameBox, askBox, rowBox] = [await row.locator(".list-row-text").boundingBox(), await ask.boundingBox(), await row.boundingBox()];
    assert(askBox.y >= nameBox.y + nameBox.height, "the question is under the name");
    assert(askBox.x >= rowBox.x - 1 && askBox.x + askBox.width <= rowBox.x + rowBox.width + 1, "and inside the row");
    assert(await ask.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight), "its text is not cut");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing overflows");

    await ask.click();
    await row.waitFor({ state: "detached" });
    assert(!files.has(`uploads/${FACTURE}`));
    assert.deepEqual(asked, [["delete", `uploads/${FACTURE}`]]);
    const undo = page.getByRole("button", { name: /^Annuler.*facture-electricite/ });
    await undo.click();
    await page.locator(".lib-row", { hasText: FACTURE }).waitFor();
    assert.deepEqual(asked[1], ["restore", `uploads/${FACTURE}`, "v-0"], "the copy this deletion kept, not another one");
    await undo.waitFor({ state: "detached" });
    assert((await names(page)).includes(FACTURE), "the list shows it again");
    await page.close();
  });
}

test("two files deleted in a row can both be taken back, and the only file of a folder too", { skip, timeout: 120_000 }, async () => {
  const { page, files } = await open(390, 334);
  await folder(page, "uploads");
  for (const name of [FACTURE, "limite.bin"]) {
    await page.getByRole("button", { name: `Supprimer ${name}` }).click();
    await page.locator(".lib-del.is-armed").click();
    await page.locator(".lib-row", { hasText: name }).waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: /^Annuler.*facture-electricite/ }).click();
  await page.locator(".lib-row", { hasText: FACTURE }).waitFor();
  await page.getByRole("button", { name: /^Annuler.*limite\.bin/ }).click();
  await page.locator(".lib-row", { hasText: "limite.bin" }).waitFor();
  assert.equal(files.size, 4);

  await page.locator(".crumbs button").first().click();
  await folder(page, "seul");
  await page.getByRole("button", { name: "Supprimer unique.txt" }).click();
  await page.locator(".lib-del.is-armed").click();
  await page.getByText("Ce dossier est vide.").waitFor();
  await page.getByRole("button", { name: /^Annuler.*unique\.txt/ }).click();
  await page.locator(".lib-row", { hasText: "unique.txt" }).waitFor();
  assert(files.has("seul/unique.txt"));
  await page.close();
});

test("a file above the server's limit: the question says it is final, and nothing pretends to bring it back", { skip, timeout: 120_000 }, async () => {
  const { page } = await open(390, 334);
  await folder(page, "uploads");
  await page.getByRole("button", { name: "Supprimer limite.bin" }).click();
  assert.doesNotMatch(await page.locator(".lib-del.is-armed").innerText(), /définitivement/, "exactly the limit is still kept");
  await page.locator(".lib-row", { hasText: "limite.bin" }).locator(".lib-del:not(.is-armed)").waitFor(); // the question goes away by itself
  await page.getByRole("button", { name: "Supprimer film.mp4" }).click();
  const ask = page.locator(".lib-del.is-armed");
  assert.match(await ask.innerText(), /Supprimer définitivement « film\.mp4 »/);
  assert.doesNotMatch(await ask.innerText(), /annuler/i);
  await ask.click();
  await page.locator(".lib-row", { hasText: "film.mp4" }).waitFor({ state: "detached" });
  assert.equal(await page.getByRole("button", { name: /^Annuler/ }).count(), 0);
  await page.close();
});
