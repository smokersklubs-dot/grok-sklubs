// The voice-over button (real Chromium with a fake microphone) and the SRT import of the subtitles panel, on a phone
// (dev gallery, section=studio). The upload is answered by the test: it checks what the editor sends and what it
// does with the answer. The fake microphone is Chromium's own test tone, not a real recording.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

async function open(t, { mic = true } = {}) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({
    executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ ...playwright.devices["iPhone 13"], permissions: mic ? ["microphone"] : [] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  const uploads = () => page.evaluate(() => window.__studioUploads);
  return { page, errors, uploads };
}
const lastDraft = page => page.evaluate(() => window.__studioSaves.at(-1)?.story);

test("voice-over: record from the fake microphone, stop, the take becomes a sound track at the playhead", { skip, timeout: 120_000 }, async t => {
  const { page, errors, uploads } = await open(t);
  await page.locator(".studio-phone-bar").waitFor();
  const soundSegs = () => page.locator('.studio-lane[aria-label^="Son"] [data-seg]').count();
  const before = await soundSegs();
  await page.locator('[data-action="sound-group"]').tap();
  await page.locator('[data-action="voice"]').tap();
  // Recording: the same button is still there, now offering to stop (danger style), in the same place.
  await page.waitForFunction(() => document.querySelector('[data-action="voice"]')?.classList.contains("is-danger"));
  assert.match(await page.locator('[data-action="voice"]').innerText(), /Arrêter/);
  await page.waitForTimeout(1500);
  await page.locator('[data-action="voice"]').tap();
  await page.waitForFunction(() => !document.querySelector('[data-action="voice"]')?.classList.contains("is-danger"));
  // The take is a new sound track (« Son 2 »), not a segment of the existing one.
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label^="Son"] [data-seg]').length > n, before, { timeout: 20_000 });
  const sent = await uploads();
  assert.equal(sent.length, 1, "one upload");
  assert.match(sent[0].name, /^voix-off-\d+\.(webm|m4a)$/);
  assert.match(sent[0].type, /^audio\//);
  assert.ok(sent[0].size > 1000, "the take holds audio: " + sent[0].size + " bytes");
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.clips?.some(c => c.kind === "audio" && /^[0-9a-f-]{36}$/.test(c.id)));
  const clip = (await lastDraft(page)).clips.find(c => c.kind === "audio" && /^[0-9a-f-]{36}$/.test(c.id));
  assert.equal(clip.start, 0, "placed where the playhead was");
  assert.deepEqual(errors, []);
});

test("voice-over: a refused microphone says so and leaves the film alone", { skip, timeout: 120_000 }, async t => {
  const { page, errors, uploads } = await open(t, { mic: false });
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")); });
  await page.reload();
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.locator('[data-action="sound-group"]').tap();
  await page.locator('[data-action="voice"]').tap();
  await page.getByText("Accès au micro refusé").waitFor();
  assert.equal((await uploads()).length, 0);
  assert.equal(await page.locator('[data-action="voice"]').evaluate(b => b.classList.contains("is-danger")), false);
  assert.deepEqual(errors, []);
});

test("SRT import: a real file replaces the subtitles; a broken one is refused with a message", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t);
  await page.locator('[data-action="captions"]').tap();
  await page.getByRole("dialog", { name: "Textes" }).waitFor();
  await page.locator(".studio-subtitle-editor summary").tap();
  const input = page.locator('.studio-subtitle-editor input[type="file"]');
  const srt = "1\n00:00:00,500 --> 00:00:02,000\nBonjour\n\n2\n00:00:02,500 --> 00:00:04,000\n<i>Le</i> monde\n";
  await input.setInputFiles({ name: "film.srt", mimeType: "application/x-subrip", buffer: Buffer.from(srt) });
  await page.waitForFunction(() => document.querySelectorAll(".studio-subtitle-cue").length === 2);
  assert.deepEqual(await page.locator(".studio-subtitle-cue textarea").evaluateAll(l => l.map(x => x.value)), ["Bonjour", "Le monde"]);
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.captions?.length === 2);
  assert.deepEqual((await lastDraft(page)).captions, [{ start: 0.5, end: 2, text: "Bonjour" }, { start: 2.5, end: 4, text: "Le monde" }]);
  // Overlapping cues are refused with the panel's message, and the subtitles stay as they were.
  await input.setInputFiles({ name: "mauvais.srt", mimeType: "text/plain", buffer: Buffer.from("1\n00:00:01,000 --> 00:00:03,000\nA\n\n2\n00:00:02,000 --> 00:00:04,000\nB\n") });
  await page.getByRole("alert").filter({ hasText: "chevauchent" }).waitFor();
  assert.equal(await page.locator(".studio-subtitle-cue").count(), 2);
  await input.setInputFiles({ name: "vide.srt", mimeType: "text/plain", buffer: Buffer.from("rien ici") });
  await page.getByRole("alert").filter({ hasText: "illisible" }).waitFor();
  assert.deepEqual(errors, []);
});
