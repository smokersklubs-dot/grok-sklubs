import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pageAudit } from "./a11y-rules.mjs";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/voice-evaluation-ui-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Optional locally, required by the browser gate. */ }

test("voice reader: local import, honest diagnostics, comparison guards, reset and responsive access", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async context => {
  const benchmark = JSON.parse(await readFile(join(root, "../docs/voice/fr-benchmark.json"), "utf8"));
  // Synthetic adversarial UI input only; this is not a recorded hardware or provider run.
  const run = structuredClone(benchmark.runTemplate);
  Object.assign(run, { runId: "synthetic-ui-only", status: "PASS_PHYSICAL", startedAtUtc: "2026-12-14T10:00:00Z" });
  Object.assign(run.client, { physicalDevice: true });
  Object.assign(run.measurement, { basis: "acoustic-recording", calibratedCommonClock: true,
    acousticCaptureMethod: "AudioContext.currentTime test fixture", clockOrigin: "performance.now()", uncertaintyMs: 1, recordingSampleRateHz: 24000 });
  const raw = { schemaVersion: 1, kind: "sklubot.voice-evaluation", benchmark: { id: benchmark.id, version: benchmark.version, language: "fr-FR" },
    evaluationMode: "conversation", run,
    turns: [{ ...structuredClone(benchmark.turnResultTemplate), caseId: "FR-01", trialId: "synthetic-1", cohort: "nominal", result: "PASS_PHYSICAL",
      humanSpeechEndMs: 1000, assistantAnyAudioStartMs: 1100, assistantContentStartMs: 1400 },
    { ...structuredClone(benchmark.turnResultTemplate), caseId: "FR-02", trialId: "synthetic-2", cohort: "nominal", result: "FAIL",
      failureOrExclusionReason: '<img src="https://voice-import-malicious.invalid/collect" onerror="window.__voiceUnsafe=true">',
      authorizedEvidenceLocation: "https://voice-import-malicious.invalid/private" }],
    diagnostics: { events: [{ event: "chunk-scheduled", atMs: 100, startsInMs: 0 }], dropped: 2 } };
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-voice-report-vite-"));
  let vite, browser;
  context.after(async () => { await browser?.close(); await vite?.close(); await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }); });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "voice-report-ui-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) { if (id === `\0${entry}`) return `
      import React from "react"; import { createRoot } from "react-dom/client";
      import { EvaluationCenter } from "/src/components/EvaluationCenter.tsx";
      import { useStore } from "/src/store.ts";
      import { voiceMark, getVoiceDiagnostics } from "/src/lib/voiceDiagnostics.ts";
      import "/src/styles/tokens.css"; import "/src/styles/base.css";
      useStore.setState({locale:"fr"});
      window.__testVoiceTrace = {voiceMark,getVoiceDiagnostics};
      createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode,null,React.createElement(EvaluationCenter)));
    `; },
    configureServer(server) { server.middlewares.use("/__test_voice_report", async (_request, response) => {
      response.setHeader("content-type", "text/html");
      response.end(await server.transformIndexHtml("/__test_voice_report", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Voice report import regression</title></head><body><main id="root"></main><script type="module" src="${entry}"></script></body></html>`));
    }); },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  for (const [label, width, height] of [["desktop", 1280, 1000], ["mobile", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "fr-FR" });
    const errors = [], requests = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${vite.resolvedUrls.local[0]}__test_voice_report`, { waitUntil: "networkidle" });
    assert.equal(await page.locator('input[type="file"]').count(), 1, "existing evaluation import remains unchanged while voice panel is closed");
    await page.locator(".voice-evaluation-panel > summary").click();
    const panel = page.locator(".voice-evaluation-reader"), input = panel.locator('input[type="file"]');
    await panel.getByText("Aucun rapport vocal importé", { exact: true }).waitFor();
    page.on("request", request => { if (!request.url().startsWith("blob:")) requests.push(request.url()); });
    await input.setInputFiles({ name: "synthetic-ui-report.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(raw)) });
    await panel.getByText("Rapport vocal importé", { exact: true }).waitFor();
    assert.equal(await panel.locator("[data-voice-cost]").innerText(), "Inconnu");
    assert.match(await panel.locator(".voice-evaluation-basis").innerText(), /Diagnostic logiciel/);
    assert.match(await panel.locator(".voice-evaluation-basis").innerText(), /n’est pas validé/);
    assert.match(await panel.locator(".voice-evaluation-cohort").innerText(), /400 ms/);
    assert.match(await panel.locator(".evaluation-attestation").innerText(), /déclarations/);
    await panel.locator("summary").filter({ hasText: "Détail des essais" }).click();
    assert.match(await panel.locator("table").last().innerText(), /voice-import-malicious/);
    assert.equal(await panel.locator("img,script,audio").count(), 0);
    assert.equal(await page.evaluate(() => window.__voiceUnsafe), undefined);
    await panel.locator("summary").filter({ hasText: "Diagnostic logiciel joint" }).click();
    assert.match(await panel.innerText(), /Événements perdus: 2/);
    assert.deepEqual(await page.evaluate(`(${pageAudit.toString()})()`), [], `${label}: accessibility audit`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no page overflow`);
    if (label === "desktop") {
      const capture = panel.locator(".voice-diagnostic-controls");
      await capture.locator("summary").click();
      assert.equal(await page.evaluate(() => window.__testVoiceTrace.getVoiceDiagnostics().enabled), false, "opening reader does not activate tracing");
      await capture.getByRole("button", { name: "Activer une nouvelle trace", exact: true }).click();
      // Real bounded diagnostic module, deliberately injected software events; no microphone or physical proof.
      await page.evaluate(() => {
        for (let i = 0; i < 4100; i++) window.__testVoiceTrace.voiceMark("chunk-scheduled", { audioId: i, startsInMs: 25, spokenText: "must-not-export" });
      });
      await capture.getByRole("button", { name: "Arrêter la trace", exact: true }).click();
      assert.match(await capture.innerText(), /Événements conservés: 4096/);
      assert.match(await capture.innerText(), /Événements perdus: 4/);
      assert.equal(await page.evaluate(() => window.__testVoiceTrace.getVoiceDiagnostics().enabled), false);
      const [download] = await Promise.all([
        page.waitForEvent("download"), capture.getByRole("button", { name: "Télécharger la trace JSON", exact: true }).click(),
      ]);
      const diagnosticText = await readFile(await download.path(), "utf8"), diagnostic = JSON.parse(diagnosticText);
      assert.equal(diagnostic.kind, "sklubot.voice-diagnostics"); assert.equal(diagnostic.basis, "software-diagnostic");
      assert.equal(diagnostic.events.length, 4096); assert.equal(diagnostic.dropped, 4); assert.equal(diagnostic.enabled, false);
      assert(!diagnosticText.includes("must-not-export")); assert(!diagnosticText.includes("PASS"));
      await input.setInputFiles({ name: "diagnostic-only.json", mimeType: "application/json", buffer: Buffer.from(diagnosticText) });
      await panel.getByRole("alert").waitFor();
      assert.equal(await panel.locator(".evaluation-report-choice").count(), 1, "raw diagnostics cannot become a qualification report");
      await capture.getByRole("button", { name: "Effacer la trace", exact: true }).click();
      assert.match(await capture.innerText(), /Événements conservés: 0/);
      assert(await capture.getByRole("button", { name: "Télécharger la trace JSON", exact: true }).isDisabled());
      await input.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}") });
      await panel.getByRole("alert").waitFor();
      assert.equal(await panel.locator(".evaluation-report-choice").count(), 1, "invalid import leaves prior report intact");
      const other = structuredClone(raw); other.run.runId = "other-synthetic"; other.run.client.networkCondition = "mobile";
      await input.setInputFiles({ name: "other-synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(other)) });
      await panel.locator("select").selectOption(other.run.runId);
      assert.match(await panel.locator(".voice-evaluation-comparison").innerText(), /comparaison chiffrée désactivée/);
      assert.equal(await panel.locator(".voice-evaluation-comparison table").count(), 0);
      await panel.getByRole("button", { name: "Vider les rapports vocaux", exact: true }).click();
      await panel.getByText("Aucun rapport vocal importé", { exact: true }).waitFor();
      assert.equal(await panel.locator(".evaluation-report-choice").count(), 0);
    }
    assert.deepEqual(requests, [], `${label}: imports must not upload, fetch evidence or invoke a provider`);
    assert.deepEqual(errors, [], `${label}: no browser errors`);
    await page.close();
  }
});
