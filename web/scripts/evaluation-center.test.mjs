import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pageAudit } from "./a11y-rules.mjs";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repository = join(root, "..");
const reportPath = resolve(repository, process.env.SKLUBOT_EVALUATION_REPORT || "docs/intelligence/runs/2026-12-07/codex-file-create-2026-12-07-01.json");
const shots = process.env.SKLUBOT_EVALUATION_SHOTS ? resolve(repository, process.env.SKLUBOT_EVALUATION_SHOTS) : null;
const entry = "/evaluation-center-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Optional locally; required by the CI browser gate. */ }

test("imported real failure: honest costs, safe evidence, reset, comparison and responsive access", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (context) => {
  // The committed report is a real failed execution, not a synthetic success or a provider benchmark.
  const recorded = JSON.parse(await readFile(reportPath, "utf8"));
  assert.equal(recorded.mode, "live");
  assert(recorded.results.some(result => !result.passed), "the regression exercises a recorded failure");
  assert(recorded.calls.some(call => call.costUsd === null), "the regression exercises missing cost telemetry");
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-evaluation-vite-"));
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "evaluation-center-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { EvaluationCenter } from "/src/components/EvaluationCenter.tsx";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        useStore.setState({ locale: "fr" });
        createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode, null,
          React.createElement(EvaluationCenter)));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_evaluation", async (_req, response) => {
        response.setHeader("content-type", "text/html");
        response.end(await server.transformIndexHtml("/__test_evaluation", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Evaluation report regression</title></head><body><main id="root"></main><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  if (shots) await mkdir(shots, { recursive: true });

  for (const [label, width, height] of [["desktop", 1280, 1000], ["mobile", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "fr-FR" });
    const errors = [], requests = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${vite.resolvedUrls.local[0]}__test_evaluation`, { waitUntil: "networkidle" });
    await page.getByText("Aucune exécution à afficher", { exact: true }).waitFor();
    page.on("request", request => requests.push(request.url()));
    const input = page.locator('input[type="file"]');
    await input.setInputFiles(reportPath);
    await page.getByText("Rapport importé", { exact: true }).waitFor();
    await page.getByText("Exécution réelle déclarée", { exact: true }).waitFor();
    assert.match(await page.locator(".evaluation-stats").innerText(), /Inconnu/);
    assert.match(await page.locator(".evaluation-stats").innerText(), /0 \/ 1/);
    assert.equal(await page.locator(".evaluation-mission .evaluation-badge").innerText(), "Erreur d’exécution");
    await page.locator("summary").filter({ hasText: `Journal des appels au modèle (${recorded.calls.length})` }).click();
    if (recorded.nativeCalls?.length) {
      await page.locator("summary").filter({ hasText: `Diagnostics du moteur natif (${recorded.nativeCalls.length})` }).click();
      assert.match(await page.locator(".evaluation-center").innerText(), new RegExp(recorded.nativeCalls[0].failure));
    }
    // Screenshots capture only the genuine imported report, before any adversarial test mutations below.
    if (shots) await page.screenshot({ path: join(shots, `evaluation-actual-failure-${label}.png`), fullPage: true });
    assert.deepEqual(await page.evaluate(`(${pageAudit.toString()})()`), [], `${label}: accessibility audit`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no horizontal overflow`);

    if (label === "desktop") {
      await input.setInputFiles(reportPath);
      assert.match(await page.getByRole("alert").innerText(), /même identifiant/);
      assert.equal(await page.locator(".evaluation-report-choice").count(), 1);

      // A simulated success claim with no response must not replace the genuine failure in the view.
      const contradictory = structuredClone(recorded);
      Object.assign(contradictory, { runId: "contradictory-import-regression", mode: "mock-integration", calls: [] });
      Object.assign(contradictory.results[0], { passed: true, status: "passed", error: null, failureCode: null,
        finalReport: "Synthetic import regression only.", checks: { outcome: true, permissions: true, completed: true } });
      await input.setInputFiles({ name: "simulated-contradictory-import.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(contradictory)) });
      await page.getByRole("alert").filter({ hasText: "incohérences" }).waitFor();
      assert.match(await page.getByRole("alert").innerText(), /incohérences/);
      assert.equal(await page.locator(".evaluation-report-choice").count(), 1);
      assert.match(await page.locator(".evaluation-stats").innerText(), /0 \/ 1/);
      assert.equal(await page.locator(".evaluation-mission .evaluation-badge").innerText(), "Erreur d’exécution");

      // Clearly marked simulated mutation, used only to exercise import safety and comparison guards.
      const hostile = structuredClone(recorded);
      Object.assign(hostile, { runId: "adversarial-ui-regression", mode: "mock-integration", fixtureDigest: "b".repeat(64),
        artifacts: [{ path: "../private/file.png", url: "https://evaluation-malicious.invalid/collect", sha256: "c".repeat(64) }] });
      hostile.results[0].finalReport = '<img src="https://evaluation-malicious.invalid/collect" onerror="window.__evaluationExecuted=true"><script>window.__evaluationExecuted=true</script>';
      await input.setInputFiles({ name: "simulated-adversarial-ui-regression.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(hostile)) });
      await page.locator(".evaluation-comparison select").selectOption(hostile.runId);
      assert.match(await page.locator(".evaluation-comparison").innerText(), /comparaison directe est désactivée/);
      assert.equal(await page.locator(".evaluation-comparison table").count(), 0);
      await page.locator(".evaluation-report-choice").filter({ hasText: "simulated-adversarial-ui-regression.json" }).locator("button").first().click();
      assert.equal(await page.locator(".evaluation-final p").innerText(), hostile.results[0].finalReport);
      assert.equal(await page.locator(".evaluation-center img, .evaluation-center script").count(), 0);
      assert.equal(await page.evaluate(() => window.__evaluationExecuted), undefined);

      await page.getByRole("button", { name: "Vider les rapports", exact: true }).click();
      await page.getByText("Aucune exécution à afficher", { exact: true }).waitFor();
      assert.equal(await page.locator(".evaluation-report-choice").count(), 0);
      await input.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}") });
      assert.match(await page.getByRole("alert").innerText(), /version de rapport/);
    }
    assert.deepEqual(requests, [], `${label}: imports must not request URLs or upload files`);
    assert.deepEqual(errors, [], `${label}: no browser errors`);
    await page.close();
  }
});
