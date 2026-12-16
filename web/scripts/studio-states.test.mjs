// The Studio's in-between moments (the « États » of the maquette): a film without any media shows one drop zone with
// « Importer des fichiers »; a file being sent shows in the bin with its progress while the editor stays usable; an
// export shows a status card while it renders, then « Export terminé » with play and download. Real Chromium, gallery.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

async function open(t, query) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&${query}`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  return { page, errors };
}

test("empty film: one drop zone; a file being sent shows its progress, then joins the bin", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "bare=1");
  const drop = page.locator(".studio-bin-drop");
  await drop.waitFor();
  assert.match(await drop.innerText(), /Glisse tes vidéos et images ici[\s\S]*Importer des fichiers/);
  const box = await drop.locator(".btn-primary").boundingBox();
  assert.ok(box.height >= 43.5, "the import button is a 44 px target");
  // The gallery answers uploads at once: hold the answer so the sending state can be seen.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const url = String(typeof input === "string" ? input : input.url);
      if (url.endsWith("/bots/gallery-bot/uploads") && init?.method === "POST") await new Promise(r => setTimeout(r, 1500));
      return real(input, init);
    };
  });
  await drop.locator("input[type=file]").setInputFiles({ name: "plage.wav", mimeType: "audio/wav", buffer: Buffer.alloc(64) });
  const sending = page.locator(".studio-bin-item.is-uploading");
  await sending.waitFor();
  assert.match(await sending.innerText(), /plage\.wav[\s\S]*Envoi/);
  await sending.waitFor({ state: "detached", timeout: 10_000 });
  assert.ok(await page.locator(".studio-bin-item").count() >= 1, "the sent file is in the bin");
  assert.equal(await page.locator(".studio-bin-drop").count(), 0, "the drop zone gives way to the media");
  assert.deepEqual(errors, []);
});

test("export under way: a status card while it renders, then « Export terminé » with play and download", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "");
  await page.evaluate(() => {
    const real = window.fetch;
    const json = body => Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));
    window.fetch = (input, init) => {
      const url = String(typeof input === "string" ? input : input.url);
      if (url.includes("/bots/gallery-bot/studio-mp4") && init?.method === "POST") return json({ id: "job-1", state: "working", narration: false, language: "fr" });
      if (url.includes("/bots/gallery-bot/studio-mp4/job-1")) return json({ id: "job-1", state: "ready", narration: false, language: "fr", file: { path: "files/exports/escapade.mp4", name: "escapade.mp4" } });
      return real(input, init);
    };
  });
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Exporter la vidéo" });
  await dialog.waitFor();
  await page.waitForFunction(() => !document.querySelector(".studio-export-foot .btn-primary")?.hasAttribute("disabled"));
  await dialog.locator(".studio-export-foot .btn-primary").click();
  const card = page.locator(".studio-export-status");
  await card.waitFor();
  assert.match(await card.innerText(), /Rendu en cours · TikTok[\s\S]*continuer à monter[\s\S]*Arrêter l'export/);
  await page.locator(".studio-export-status.is-done").waitFor({ timeout: 10_000 });
  const done = await page.locator(".studio-export-status.is-done").innerText();
  assert.match(done, /Export terminé[\s\S]*escapade\.mp4[\s\S]*Lire[\s\S]*Télécharger/);
  await page.locator(".studio-export-status.is-done").getByRole("button", { name: "Masquer" }).click();
  assert.equal(await page.locator(".studio-export-status").count(), 0, "the card can be hidden");
  assert.deepEqual(errors, []);
});
