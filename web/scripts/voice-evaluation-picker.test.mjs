import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pageAudit } from "./a11y-rules.mjs";
import { browserWhy, mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium;
try { ({ chromium } = await import("playwright")); } catch {}

// Synthetic PCM silence for browser metadata validation only. No real voice, engine or training is used.
function wav(seconds) {
  const bytes = Math.round(seconds * 16000) * 2, out = Buffer.alloc(44 + bytes);
  out.write("RIFF", 0); out.writeUInt32LE(36 + bytes, 4); out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(16000, 24); out.writeUInt32LE(32000, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write("data", 36); out.writeUInt32LE(bytes, 40); return out;
}

test("native internal voice UI: local checks, consent, clone/select/delete, lab gate and account secret isolation", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout: 120_000,
}, async context => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-internal-voice-ui-"));
  let vite, browser;
  context.after(async () => { await browser?.close(); await vite?.close(); await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }); });
  const entry = "/internal-voice-ui-test.mjs";
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "internal-voice-ui-test", enforce: "pre", resolveId(id) { if (id === entry) return "\0" + entry; },
    load(id) { if (id === "\0" + entry) return `
      import React from "react"; import { createRoot } from "react-dom/client";
      import { BotVoicePicker } from "/src/components/VoicePicker.tsx";
      import { VoiceSection } from "/src/components/WorkspacesMailVoice.tsx";
      import { useStore } from "/src/store.ts";
      import { setLocale as applyLocale } from "/src/i18n/index.ts";
      import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/panels.css";
      const params = new URLSearchParams(location.search);
      const locale = params.get("locale") || "fr";
      await applyLocale(locale); useStore.setState({locale,bots:{}});
      const element = params.has("settings") ? React.createElement(VoiceSection) : React.createElement(BotVoicePicker,{bot:{id:"ui-bot",name:"Bot témoin",voice:{lang:"fr"}}});
      createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode,null,element));
    `; },
    configureServer(server) { server.middlewares.use("/__test_internal_voice", async (_request, response) => {
      response.setHeader("content-type", "text/html");
      response.end(await server.transformIndexHtml("/__test_internal_voice", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Internal voice UI regression</title></head><body><main id="root"></main><script type="module" src="${entry}"></script></body></html>`));
    }); },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const base = vite.resolvedUrls.local[0] + "__test_internal_voice";
  for (const [label, width, language] of [["desktop", 1280, "fr"], ["mobile", 390, "en"]]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [], calls = [], writes = [];
    page.on("pageerror", e => errors.push(e.message));
    let choice = null;
    let voices = [{ id: "clone:1111111111111111", name: "Reference initiale", kind: "clone", gender: "", language: "fr" }];
    const status = { mode: "server", stt: "whisper-cpp", tts: "pocket", reason: "", dictation: true };
    const settings = { mode: "server", stt: { provider: "whisper-cpp", url: "", model: "", language: "fr", hasKey: false }, tts: { provider: "openai", url: "https://account-key-target.invalid", voice: "old-voice", model: "old-model", hasKey: true }, bargeIn: { enabled: true, minSpeechMs: 200 }, fish: { hasKey: false }, elevenlabs: { hasKey: false } };
    await page.route("**/api/**", async route => {
      const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
      calls.push({ path, method });
      let body;
      if (path === "/api/bots/ui-bot/voice/choice") {
        if (method === "PUT") { choice = req.postDataJSON(); writes.push(choice); }
        body = { choice, account: { provider: "pocket", voice: "" }, fish: { hasKey: false }, kokoro: { available: false }, piper: { available: false }, pocket: { available: true }, omnivoice: { available: false }, status };
      } else if (path === "/api/voice/pocket/voices") body = { voices };
      else if (path === "/api/voice/pocket/clones" && method === "POST") {
        const form = await new Request("http://test.invalid", { method, headers: { "content-type": req.headers()["content-type"] }, body: req.postDataBuffer() }).formData();
        assert.equal(form.get("consent"), "true"); assert.equal(form.get("name"), "Reference test"); assert.equal(form.get("text"), "Bonjour, ceci est ma reference de test.");
        assert.equal(form.get("audio").size, wav(3).length);
        voices = [...voices, { id: "clone:2222222222222222", name: "Reference test", kind: "clone", gender: "", language: "fr" }];
        body = { clone: { id: "2222222222222222" }, voiceId: "clone:2222222222222222" };
      } else if (path === "/api/voice/pocket/clones/2222222222222222" && method === "DELETE") {
        voices = voices.filter(v => v.id !== "clone:2222222222222222"); choice = null;
        body = { removed: true, clearedBotChoices: 1, clearedAccountVoice: false };
      } else if (path === "/api/bots/ui-bot/voice/preview") { await route.fulfill({ contentType: "audio/wav", body: wav(0.1) }); return; }
      else if (path === "/api/voice") {
        if (method === "PUT") { const next = req.postDataJSON(); writes.push(next); Object.assign(settings, next); }
        body = { settings, status };
      } else if (path === "/api/voice/ollobu" && method === "GET") body = { ollobu: { url: "", hasToken: false, consent: false, configured: false, source: "" } };
      else if (path === "/api/voice/bots") body = { bots: [], fish: { hasKey: false } };
      else if (path === "/api/voice/realtime") body = { realtime: { enabled: false, available: false, model: "", voice: "", reason: "off" }, models: [], voices: [] };
      else if (path === "/api/reminder-call") body = { configured: false, enabled: false, accountSid: "", username: "", from: "", to: "", hasSecret: false, callsToday: 0 };
      else { await route.fulfill({ status: 501, json: { error: "Unexpected mock route: " + path } }); return; }
      await route.fulfill({ json: body });
    });
    await page.goto(base + "?locale=" + language, { waitUntil: "networkidle" });
    const chooseLabel = language === "fr" ? "Choisir une voix" : "Choose a voice";
    await page.getByRole("button", { name: chooseLabel, exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByText("Reference initiale", { exact: false }).waitFor();
    assert.equal(await dialog.locator("#omni-design").count(), 0, "Pocket has no unsupported prompt design");
    const input = dialog.locator('input[type="file"]'), create = dialog.getByRole("button", { name: language === "fr" ? "Créer le clone" : "Create clone", exact: true });
    assert(await create.isDisabled());
    await input.setInputFiles({ name: "oversize.wav", mimeType: "audio/wav", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    await dialog.getByRole("alert").waitFor(); assert(await create.isDisabled());
    await input.setInputFiles({ name: "short.wav", mimeType: "audio/wav", buffer: wav(1) });
    await dialog.getByText(language === "fr" ? "La référence doit durer de 2 à 30 secondes." : "The reference must last 2–30 seconds.", { exact: true }).waitFor();
    await input.setInputFiles({ name: "reference.wav", mimeType: "audio/wav", buffer: wav(3) });
    await dialog.getByText(language === "fr" ? /^Référence prête/ : /^Reference ready/).waitFor();
    await dialog.getByLabel(language === "fr" ? "Nom du clone" : "Clone name", { exact: true }).fill("Reference test");
    await dialog.getByLabel(language === "fr" ? "Transcription exacte de l’échantillon (obligatoire)" : "Exact sample transcript (required)", { exact: true }).fill("Bonjour, ceci est ma reference de test.");
    assert(await create.isDisabled(), "consent is required after valid file/name/transcript");
    assert(!calls.some(c => c.method === "POST"), "file metadata checks never upload or generate");
    await dialog.getByRole("checkbox").check();
    await create.click();
    const card = dialog.locator("li.voice-item").filter({ hasText: "Reference test" });
    await card.waitFor();
    assert.equal(await input.inputValue(), "", "reference is cleared after successful creation");
    assert.equal(await dialog.getByRole("checkbox").isChecked(), false);
    assert.deepEqual(await page.evaluate(`(${pageAudit.toString()})()`), [], label + ": named, accessible controls");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ": no horizontal overflow");
    assert(await page.evaluate(() => { const b = document.querySelector(".modal-body"); return b.scrollWidth <= b.clientWidth; }), label + ": no horizontal overflow inside the picker");
    await card.getByRole("button", { name: language === "fr" ? "Choisir" : "Choose", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(writes.at(-1), { provider: "pocket", voiceId: "clone:2222222222222222", name: "Reference test", author: "Pocket TTS", language: "fr" });
    await page.getByRole("button", { name: chooseLabel, exact: true }).click(); dialog = page.getByRole("dialog");
    const selected = dialog.locator("li.voice-item").filter({ hasText: "Reference test" });
    await selected.getByRole("button", { name: (language === "fr" ? "Écouter" : "Listen") + " — Reference test", exact: true }).click();
    await selected.getByRole("button", { name: (language === "fr" ? "Supprimer le clone" : "Delete clone") + " — Reference test", exact: true }).click();
    assert(!calls.some(c => c.method === "DELETE"), "deletion requires explicit confirmation");
    await selected.getByRole("button", { name: language === "fr" ? "Confirmer la suppression" : "Confirm deletion", exact: true }).click();
    await selected.waitFor({ state: "hidden" });
    await dialog.getByRole("tab", { name: language === "fr" ? "OmniVoice · labo" : "OmniVoice · lab", exact: true }).click();
    await dialog.getByText(language === "fr" ? /Ce laboratoire non commercial est désactivé/ : /This non-commercial lab is off/).waitFor();
    assert.equal(await dialog.locator('input[type="file"]').count(), 0);
    assert(!calls.some(c => c.path.includes("omnivoice")), "disabled lab cannot invoke its engine");
    await page.goto(base + "?settings=1&locale=" + language, { waitUntil: "networkidle" });
    // Ollobu is the default visible voice card; legacy providers require an explicit opening.
    const legacy = page.locator("details.voice-legacy");
    await page.locator(".ollobu-card").waitFor();
    assert.equal(await legacy.evaluate(el => el.open), false, "legacy settings remain collapsed by default");
    await legacy.locator("summary").click();
    assert.equal(await legacy.evaluate(el => el.open), true);
    const ttsLabel = language === "fr" ? "Texte vers voix" : "Text to speech";
    const tts = legacy.locator(".voice-card").filter({ has: page.getByRole("combobox", { name: ttsLabel, exact: true }) });
    const provider = tts.getByRole("combobox", { name: ttsLabel, exact: true });
    assert.equal(await provider.inputValue(), "openai");
    const accountSecret = tts.locator('input[type="password"]');
    await accountSecret.fill("unsent-test-secret");
    assert.equal(await accountSecret.inputValue(), "unsent-test-secret", "exercise an unsaved account key before switching");
    await provider.selectOption("pocket");
    assert.equal(await tts.locator('input[type="password"]').count(), 0);
    assert.equal(await tts.locator('input').count(), 1, "only the voice id remains, no account endpoint field");
    await tts.locator("input").fill("clone:1111111111111111");
    await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/voice") && r.request().method() === "PUT"),
      page.locator("#root > .row-end").getByRole("button", { name: language === "fr" ? "Enregistrer" : "Save", exact: true }).click(),
    ]);
    assert.deepEqual(writes.at(-1).tts, { provider: "pocket", voice: "clone:1111111111111111" });
    assert.equal(writes.at(-1).ttsKey, undefined);
    assert(!JSON.stringify(writes).includes("unsent-test-secret"));
    assert.deepEqual(errors, [], label + ": no browser errors");
    await page.close();
  }
});
