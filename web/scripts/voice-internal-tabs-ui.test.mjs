import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pageAudit } from "./a11y-rules.mjs";
import { mustRun } from "./require-env.mjs";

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

// Browser coverage of the voice picker's Pocket and OmniVoice tabs (VoicePicker.tsx) and of the account TTS card
// (WorkspacesMailVoice.tsx): consent attestation before any clone, two-step clone deletion, choice, preview, the
// unavailable-engine gate and account secret isolation. The server side (consent refusal, clone create/delete, bots
// released after deletion, owner isolation, guards) is covered by server/test/voice-pocket.test.ts and
// server/test/voice-omnivoice.test.ts.
test("voice picker internal tabs: Pocket consent, clone/select/preview/delete, unavailable OmniVoice gate and account secret isolation", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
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
        assert.equal(form.get("consent"), "true"); assert.equal(form.get("name"), "Reference test"); assert.equal(form.get("language"), "fr");
        assert.equal(form.get("audio").size, wav(3).length);
        voices = [...voices, { id: "clone:2222222222222222", name: "Reference test", kind: "clone", gender: "", language: "fr" }];
        body = { clone: { id: "2222222222222222" }, voiceId: "clone:2222222222222222" };
      } else if (path === "/api/voice/pocket/clones/2222222222222222" && method === "DELETE") {
        voices = voices.filter(v => v.id !== "clone:2222222222222222"); choice = null;
        body = { removed: true, clearedBotChoices: 1, clearedAccountVoice: false };
      } else if (path === "/api/bots/ui-bot/voice/preview") { await route.fulfill({ contentType: "audio/wav", body: wav(0.1) }); return; }
      else if (path === "/api/voice") {
        if (method === "PUT") {
          // The real route answers with the full normalized settings; an internal engine keeps no account URL, model or key.
          const next = req.postDataJSON(); writes.push(next);
          Object.assign(settings, next, { stt: { ...settings.stt, ...next.stt }, tts: { ...settings.tts, url: "", model: "", hasKey: false, ...next.tts } });
        }
        body = { settings, status };
      } else if (path === "/api/voice/bots") body = { bots: [], fish: { hasKey: false } };
      else if (path === "/api/voice/realtime") body = { realtime: { enabled: false, available: false, model: "", voice: "", reason: "off" }, models: [], voices: [] };
      else if (path === "/api/reminder-call") body = { configured: false, enabled: false, accountSid: "", username: "", from: "", to: "", hasSecret: false, callsToday: 0 };
      else { await route.fulfill({ status: 501, json: { error: "Unexpected mock route: " + path } }); return; }
      await route.fulfill({ json: body });
    });
    await page.goto(base + "?locale=" + language, { waitUntil: "networkidle" });
    const chooseLabel = language === "fr" ? "Choisir une voix" : "Choose a voice";
    const pocketTab = language === "fr" ? "Pocket (gratuit)" : "Pocket (free)";
    await page.getByRole("button", { name: chooseLabel, exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: pocketTab, exact: true }).click();
    await dialog.getByText("Reference initiale", { exact: false }).waitFor();
    assert.equal(await dialog.locator("#omni-design").count(), 0, "Pocket has no unsupported prompt design");
    const input = dialog.locator('input[type="file"]'), create = dialog.getByRole("button", { name: language === "fr" ? "Créer le clone" : "Create clone", exact: true });
    assert(await create.isDisabled(), "no clone without a reference file");
    assert(!calls.some(c => c.method === "POST"), "opening the picker never uploads or generates");
    await input.setInputFiles({ name: "reference.wav", mimeType: "audio/wav", buffer: wav(3) });
    await dialog.getByPlaceholder(language === "fr" ? "Nom du clone" : "Clone name", { exact: true }).fill("Reference test");
    assert(await create.isDisabled(), "no clone before the consent attestation");
    await dialog.getByRole("checkbox").check();
    await create.click();
    const card = dialog.locator("li.voice-item").filter({ hasText: "Reference test" });
    await card.waitFor();
    assert(await create.isDisabled(), "the reference is cleared after successful creation");
    assert.equal(await input.inputValue(), "", "the file input is reset");
    assert.equal(await dialog.getByRole("checkbox").isChecked(), false, "consent is asked again for the next clone");
    assert.deepEqual(await page.evaluate(`(${pageAudit.toString()})()`), [], label + ": named, accessible controls");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ": no horizontal overflow");
    assert(await page.evaluate(() => { const b = document.querySelector(".modal-body"); return b.scrollWidth <= b.clientWidth; }), label + ": no horizontal overflow inside the picker");
    await card.getByRole("button", { name: language === "fr" ? "Choisir" : "Choose", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(writes.at(-1), { provider: "pocket", voiceId: "clone:2222222222222222", name: "Reference test", author: "Pocket TTS clone", language: "fr" });
    await page.getByRole("button", { name: chooseLabel, exact: true }).click(); dialog = page.getByRole("dialog");
    assert.equal(await dialog.getByRole("tab", { name: pocketTab, exact: true }).getAttribute("aria-selected"), "true", "the chosen provider tab opens first");
    const selected = dialog.locator("li.voice-item").filter({ hasText: "Reference test" });
    await selected.getByRole("button", { name: language === "fr" ? "Choisie" : "Chosen", exact: true }).waitFor();
    assert(await selected.getByRole("button", { name: language === "fr" ? "Choisie" : "Chosen", exact: true }).isDisabled());
    await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/bots/ui-bot/voice/preview")),
      selected.getByRole("button", { name: language === "fr" ? "Écouter" : "Listen", exact: true }).click(),
    ]);
    await selected.getByRole("button", { name: (language === "fr" ? "Supprimer le clone" : "Delete clone") + " — Reference test", exact: true }).click();
    assert(!calls.some(c => c.method === "DELETE"), "deletion requires explicit confirmation");
    await selected.getByRole("button", { name: language === "fr" ? "Confirmer la suppression" : "Confirm deletion", exact: true }).click();
    await selected.waitFor({ state: "hidden" });
    assert(calls.some(c => c.method === "DELETE" && c.path === "/api/voice/pocket/clones/2222222222222222"));
    assert.equal(await dialog.locator("li.voice-item").filter({ hasText: "Reference initiale" }).getByRole("button", { name: (language === "fr" ? "Supprimer le clone" : "Delete clone") + " — Reference initiale", exact: true }).count(), 1, "each own clone can be deleted");
    await dialog.getByRole("tab", { name: language === "fr" ? "OmniVoice (gratuit)" : "OmniVoice (free)", exact: true }).click();
    await dialog.getByText(language === "fr" ? /^OmniVoice n'est pas installé sur ce serveur/ : /^OmniVoice is not installed on this server/).waitFor();
    assert.equal(await dialog.locator('input[type="file"]').count(), 0);
    assert(!calls.some(c => c.path.includes("omnivoice")), "an unavailable engine is never invoked");
    await page.goto(base + "?settings=1&locale=" + language, { waitUntil: "networkidle" });
    const tts = page.locator(".voice-card").nth(1);
    await tts.locator('input[type="password"]').fill("unsent-test-secret");
    await tts.locator("select").first().selectOption("pocket");
    assert.equal(await tts.locator('input[type="password"]').count(), 0);
    assert.equal(await tts.getByLabel(language === "fr" ? "Adresse" : "Address", { exact: true }).inputValue(), "", "the account endpoint is not carried over to the internal engine");
    await tts.getByPlaceholder("fr:estelle", { exact: true }).fill("clone:1111111111111111");
    await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/voice") && r.request().method() === "PUT"),
      page.getByRole("button", { name: language === "fr" ? "Enregistrer" : "Save", exact: true }).last().click(),
    ]);
    assert.deepEqual(writes.at(-1).tts, { provider: "pocket", voice: "clone:1111111111111111" });
    assert.equal(writes.at(-1).ttsKey, undefined);
    assert(!JSON.stringify(writes).includes("unsent-test-secret"));
    assert.deepEqual(errors, [], label + ": no browser errors");
    await page.close();
  }
});
