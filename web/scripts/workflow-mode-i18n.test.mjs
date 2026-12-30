// Workflow Studio: the « run directly or through a chantier » rule shown before a launch, and its texts in every language.
//  - logic: workflowExecutionMode (server/src/workflow-draft.ts), the same rule the server runner applies;
//  - static: every `workflow.*` key the studio uses exists in the 7 dictionaries, and no visible French text is left
//    hard-coded in web/src/components/Workflow*.tsx;
//  - browser (Playwright, simulated API): « Exécuter maintenant » and the routine binding are disabled with the
//    explanation for a workflow with an agent block, enabled for a data workflow; the same in English.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { browserWhy, mustRun } from "./require-env.mjs";
import { CHANTIER_ONLY_KINDS, WORKFLOW_NODE_KINDS, workflowExecutionMode } from "../../server/src/workflow-draft.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const components = join(root, "src/components");
const node = (id, kind, label = id, extra = {}) => ({ id, kind, label, ...extra });

test("direct or chantier: only agent blocks send a workflow to « Préparer un chantier »", () => {
  assert.deepEqual([...CHANTIER_ONLY_KINDS].sort(), ["agent"], "a human approval block runs directly, as a pause");
  const data = { nodes: [node("start", "trigger"), node("a", "action", "Filtrer", { config: { operation: { kind: "filter" } } }), node("c", "condition"), node("r", "report")] };
  assert.deepEqual(workflowExecutionMode(data), { mode: "direct", chantierOnly: [] });
  for (const kind of WORKFLOW_NODE_KINDS) {
    const m = workflowExecutionMode({ nodes: [node("start", "trigger"), node("x", kind, "Bloc X")] });
    assert.equal(m.mode, CHANTIER_ONLY_KINDS.includes(kind) ? "chantier" : "direct", kind);
  }
  const mixed = workflowExecutionMode({ nodes: [node("start", "trigger"), node("ag", "agent", "Rédiger"), node("ok", "approval", "Valider"), node("h", "action", "Appel")] });
  assert.equal(mixed.mode, "chantier");
  assert.deepEqual(mixed.chantierOnly.map((n) => n.label), ["Rédiger"]);
  assert.equal(workflowExecutionMode({ nodes: [node("start", "trigger"), node("ok", "approval", "Valider"), node("h", "action", "Appel")] }).mode, "direct");
});

test("the server runner and the routines use the same rule (no second copy of it)", async () => {
  const runner = await readFile(join(root, "../server/src/workflow-runner.ts"), "utf8");
  assert.match(runner, /if \(isChantierOnlyKind\(n\.kind\)\) fail\(/);
  const studio = await readFile(join(components, "WorkflowStudio.tsx"), "utf8");
  assert.match(studio, /workflowExecutionMode\(edited\)/);
  assert.match(studio, /chantierOnly=\{chantierMode \? chantierOnly : null\}/, "the run panel gets the blocking blocks");
  assert.match(studio, /disabled=\{dirty\|\|busy\|\|chantierMode\|\|!!limitReason\}/, "the routine binding is disabled in chantier mode");
});

/** "key" → text, per language, read from the dictionary files without running them. */
async function dict(lang) {
  const src = await readFile(join(root, "src/i18n", lang + ".ts"), "utf8");
  return new Map([...src.matchAll(/^ {2}"([^"]+)": ("(?:[^"\\]|\\.)*"),$/gm)].map((m) => [m[1], JSON.parse(m[2])]));
}
const workflowFiles = async () => (await readdir(components)).filter((f) => /^(Workflow\w*\.tsx|workflowLabels\.ts)$/.test(f));

test("every workflow.* text the studio shows exists in the 10 languages", async () => {
  const used = new Set();
  for (const f of await workflowFiles()) for (const m of (await readFile(join(components, f), "utf8")).matchAll(/"(workflow\.[\w.]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 400, `only ${used.size} workflow.* keys found`);
  for (const lang of ["fr", "en", "de", "es", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const d = await dict(lang);
    const missing = [...used].filter((k) => !d.has(k));
    assert.deepEqual(missing, [], `${lang}: ${missing.length} missing`);
  }
  const [fr, en, de] = [await dict("fr"), await dict("en"), await dict("de")];
  assert.equal(fr.get("workflow.run.now"), "Exécuter maintenant");
  assert.equal(en.get("workflow.run.now"), "Run now");
  assert.equal(de.get("workflow.run.now"), "Jetzt ausführen");
  assert.match(fr.get("workflow.mode.explain"), /^Ce workflow contient un bloc Agent IA : il s’exécute via « Préparer un chantier »/);
});

test("no visible French text left hard-coded in the Workflow components", async () => {
  // Strings and JSX text, comments removed. French-only letters or a list of common French words give it away.
  const FRENCH = /[àâçéèêëîïôûùœ«»’]|\b(le|la|les|des|une|aucun|aucune|pour|avec|dans|sans|ton|tes|Enregistr\w*|Ajouter|Retirer|Supprimer|Choisir|Exécut\w*)\b/;
  const found = [];
  for (const f of await workflowFiles()) {
    const src = (await readFile(join(components, f), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    const texts = [
      ...[...src.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]),
      ...[...src.matchAll(/>([^<>{}\n]+)</g)].map((m) => m[1]),
    ];
    for (const s of texts) if (s.trim() && FRENCH.test(s) && !/^workflow\./.test(s)) found.push(`${f}: ${s.slice(0, 80)}`);
  }
  assert.deepEqual(found, []);
});

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional browser test outside CI */ }
const entry = "/workflow-mode-test.mjs";

test("browser: a workflow with an agent block cannot be run now or scheduled, and says why (fr, en)", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-workflow-mode-vite-"));
  let vite, browser;
  t.after(async () => { await browser?.close(); await vite?.close(); await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }); });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "workflow-mode-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { WorkflowStudio } from "/src/components/WorkflowStudio.tsx";
      import { useStore } from "/src/store.ts";
      import { localeReady } from "/src/i18n/index.ts";
      useStore.setState({ user: { id: "u1", name: "Test", email: "test@example.test" }, bots: {} });
      localeReady.then(() => createRoot(document.getElementById("root")).render(React.createElement(WorkflowStudio)));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_workflow_mode", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_workflow_mode", `<div id="root"></div><script type="module" src="${entry}"></script>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const stored = (id, label, nodes) => ({ draft: { id, ownerId: "u1", version: 1, status: "draft", nodes: [node("start", "trigger", label), ...nodes],
    edges: nodes.map((n, i) => ({ id: "e" + i, source: i ? nodes[i - 1].id : "start", target: n.id })) }, revision: 1, createdAt: 1, updatedAt: 1 });
  const drafts = [
    stored("wf_agent", "Veille agent", [node("ag", "agent", "Rédiger la synthèse"), node("ok", "approval", "Relire")]),
    stored("wf_data", "Tri des commandes", [node("f", "action", "Filtrer", { config: { operation: { kind: "select", path: "" } } })]),
    stored("wf_large", "Large workflow", Array.from({length:50},(_,i)=>node("n"+i,"action","Block "+i,{config:{operation:{kind:"select",path:""}}}))),
  ];

  async function open(locale) {
    const page = await browser.newPage({ viewport: { width: 1320, height: 1600 }, locale });
    const errors = [], runs = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", (route) => {
      const { pathname } = new URL(route.request().url());
      const method = route.request().method();
      if (pathname === "/api/workflow-drafts" && method === "GET") return route.fulfill({ json: { drafts } });
      if (pathname === "/api/workflow-draft-agents") return route.fulfill({ json: { ids: [] } });
      if (pathname === "/api/workflow-credentials") return route.fulfill({ json: { credentials: [] } });
      if (pathname === "/api/workflow-approvals") return route.fulfill({ json: { approvals: [] } });
      const m = pathname.match(/^\/api\/workflow-drafts\/([^/]+)\/(runtime|runs|run)$/);
      if (m?.[2] === "runtime") return route.fulfill({ json: { workflowId: m[1], revision: 1, observedAt: 1, chantierId: null, chantierStatus: null, state: "unlinked", nodes: [], transfers: [] } });
      if (m?.[2] === "runs") return route.fulfill({ json: { runs: [] } });
      if (m?.[2] === "run") { runs.push(m[1]); return route.fulfill({ status: 400, json: { error: "refused" } }); }
      return route.fulfill({ json: {} });
    });
    await page.goto(`${vite.resolvedUrls.local[0]}__test_workflow_mode`);
    return { page, errors, runs };
  }

  // French.
  const fr = await open("fr-FR");
  try { await fr.page.getByRole("button", { name: /Veille agent/ }).click(); }
  catch (error) { throw new Error(`Studio did not load. Browser errors: ${fr.errors.join(" | ") || "none"}`, { cause: error }); }
  assert.equal(await fr.page.locator(".wf-run").isVisible(),false,"the editor opens without test and activation panels");
  await fr.page.getByRole("button",{name:"Test et exécution",exact:true}).click();
  const runNow = fr.page.getByRole("button", { name: "Exécuter maintenant", exact: true });
  await runNow.waitFor();
  assert.equal(await runNow.isDisabled(), true, "run now is disabled for an agent workflow");
  const note = fr.page.locator("#wf-run-blocked");
  assert.match(await note.innerText(), /Ce workflow contient un bloc Agent IA : il s’exécute via « Préparer un chantier »/);
  assert.match(await note.innerText(), /Rédiger la synthèse/);
  assert.doesNotMatch(await note.innerText(), /Relire/, "the human approval block is not a reason for a chantier");
  assert.equal(await runNow.getAttribute("aria-describedby"), "wf-run-blocked");
  assert.equal(await fr.page.getByText("Mode : chantier (agents IA et validations humaines)", { exact: true }).count(), 1);
  assert.ok(await fr.page.getByRole("button", { name: "Préparer un chantier", exact: true }).first().evaluate((b) => b.classList.contains("btn-primary")), "« Préparer un chantier » is put forward");
  await runNow.click({ force: true }).catch(() => {});
  await fr.page.getByRole("button",{name:"Activation et suivi",exact:true}).click();
  assert.equal(await fr.page.getByLabel("Agent qui porte la routine").isDisabled(), true, "the routine binding is disabled");
  assert.match(await fr.page.getByText(/^Programmation indisponible/).innerText(), /Préparer un chantier/);
  assert.equal(await fr.page.locator(".wf-run").isVisible(),false);
  assert.deepEqual(fr.runs, [], "nothing is sent to /run");

  await fr.page.getByRole("button", { name: /Tous les workflows/ }).click();
  await fr.page.getByRole("button", { name: /Tri des commandes/ }).click();
  await fr.page.getByText("Mode : exécution directe (données et appels à un service)", { exact: true }).waitFor();
  await fr.page.getByRole("button",{name:"Test et exécution",exact:true}).click();
  assert.equal(await runNow.isDisabled(), false, "run now stays available for a data workflow");
  assert.equal(await fr.page.locator("#wf-run-blocked").count(), 0);
  assert.equal(await fr.page.getByText(/^Programmation indisponible/).count(), 0);
  assert.deepEqual(fr.errors, []);

  await fr.page.getByRole("button", { name: /Tous les workflows/ }).click();
  await fr.page.getByRole("button",{name:/Large workflow/}).click();
  await fr.page.getByRole("button",{name:"Test et exécution",exact:true}).click();
  assert.equal(await runNow.isDisabled(),true,"oversized direct workflow cannot run");
  assert.match(await fr.page.locator("#wf-run-blocked").innerText(),/50 blocs et 20 appels HTTP maximum/);
  await fr.page.getByRole("button",{name:"Activation et suivi",exact:true}).click();
  assert.equal(await fr.page.getByLabel("Agent qui porte la routine").isDisabled(),true,"oversized direct workflow cannot schedule");
  await fr.page.getByRole("button", { name: /Tous les workflows/ }).click();
  await fr.page.getByRole("button",{name:/Tri des commandes/}).click();
  // Real mounted studio with simulated API: the selected graph block, not a row buried below the run history.
  const inspector = fr.page.getByTestId("wf-node-inspector");
  const picker = inspector.locator("select.wf-node-picker");
  await fr.page.locator('.react-flow__node[data-id="start"]').click();
  await inspector.waitFor();
  assert.equal(await inspector.locator(".wf-step:visible").count(), 1);
  assert.equal(await picker.inputValue(), "start");
  await fr.page.locator('.react-flow__node[data-id="f"]').click();
  await fr.page.waitForFunction(() => document.querySelector(".wf-node-picker")?.value === "f");
  assert.equal(await inspector.locator(".wf-step:visible").count(), 1);
  assert.equal(await inspector.getByRole("textbox", { name: "Nom de l’étape 2" }).inputValue(), "Filtrer");
  const connectorOpen=inspector.locator('.wf-step:visible button[aria-controls="wf-connector-action"]');
  await connectorOpen.click();
  await fr.page.locator("#wf-connector-action").waitFor();
  await picker.selectOption("start");
  assert.equal(await fr.page.locator("#wf-connector-action").isVisible(),false);
  await picker.selectOption("f");
  assert.equal(await fr.page.locator("#wf-connector-action").isVisible(),true);
  await connectorOpen.click();
  assert.equal(await fr.page.locator("#wf-connector-action").count(),0);
  assert.ok(await inspector.evaluate(el => !!(el.compareDocumentPosition(document.querySelector(".wf-run")) & Node.DOCUMENT_POSITION_FOLLOWING)),
    "editing the selected block comes before the run log");
  // Add after selected block, keep pending local HTTP input when navigating and editing a different node.
  await fr.page.getByRole("button",{name:"Ajouter un nœud",exact:true}).click();
  await fr.page.getByRole("searchbox",{name:"Rechercher des nœuds"}).fill("Appel à un service");
  await fr.page.getByRole("button",{name:"Appel à un service",exact:true}).click();
  const httpId = await picker.inputValue();
  assert.notEqual(httpId, "f");
  const address = inspector.getByLabel("Adresse du service");
  await address.fill("https://example.test/keep-pending");
  await fr.page.getByRole("button",{name:"Test et exécution",exact:true}).click();
  assert.equal(await inspector.isVisible(),false);
  await fr.page.getByRole("button",{name:"Éditeur",exact:true}).click();
  assert.equal(await address.inputValue(),"https://example.test/keep-pending","changing stage keeps unapplied HTTP text");
  await picker.selectOption("start");
  await inspector.getByRole("textbox", { name: "Nom de l’étape 1" }).fill("Commandes du jour");
  await picker.selectOption(httpId);
  assert.equal(await address.inputValue(), "https://example.test/keep-pending", "unapplied HTTP text survives unrelated graph edits");
  await fr.page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await inspector.locator(".wf-step:visible").count(), 1);
  assert.equal(await address.isVisible(), true);
  await picker.selectOption("f");
  assert.equal(await inspector.getByRole("textbox", { name: "Nom de l’étape 2" }).isVisible(), true);
  assert.equal(await address.isVisible(), false, "hidden forms do not clutter the narrow inspector");
  assert.deepEqual(fr.errors, []);
  assert.deepEqual(fr.runs, [], "editing and switching never launches a workflow");

  // English: same state, translated texts, dates follow the language (no hard-coded fr-FR).
  const en = await open("en-US");
  await en.page.getByRole("button", { name: /Veille agent/ }).click();
  await en.page.getByRole("button",{name:"Test and run",exact:true}).click();
  const runEn = en.page.getByRole("button", { name: "Run now", exact: true });
  await runEn.waitFor();
  assert.equal(await runEn.isDisabled(), true);
  assert.match(await en.page.locator("#wf-run-blocked").innerText(), /This workflow contains an AI agent block: it runs through “Prepare a project”/);
  assert.equal(await en.page.getByText("Exécuter maintenant").count(), 0);
  assert.equal(await en.page.getByRole("heading", { name: "Scenario editor" }).count(), 1);
  assert.deepEqual(en.errors, []);
});
