import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wftpl-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

const { runWorkflow } = await import("../src/workflow-runner.js");
const { WORKFLOW_TEMPLATES } = await import("../src/workflow-templates.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("tpl-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");

// Faux service local : aucune connexion réseau. Une réponse par famille d'adresse.
const calls: { method: string; url: string }[] = [];
const fetcher = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  calls.push({ method: init?.method ?? "GET", url: u });
  const body = u.includes("open-meteo") ? { current: { temperature_2m: 12.5, wind_speed_10m: 9 }, current_units: {} }
    : u.includes("frankfurter") ? { base: "EUR", rates: { USD: 1.08, GBP: 0.85 } }
    : u.includes("api.github.com") ? { stargazers_count: 321 }
    : { ok: true };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}) as never;

for (const t of WORKFLOW_TEMPLATES) {
  test(`modèle « ${t.name} » : s'exécute en manuel avec un faux service`, async () => {
    calls.length = 0;
    const draft: WorkflowDraft = { id: "tpl-" + t.id, ownerId: owner.id, version: 1, status: "draft", nodes: t.nodes as WorkflowDraft["nodes"], edges: t.edges };
    const run = await runWorkflow(draft, owner.id, { source: "manual", revision: 1, fetcher });
    assert.equal(run.status, "ok", `${t.id} : ${run.error}`);
    assert.ok(run.result && run.result !== "null", `${t.id} : un résultat lisible`);
    assert.ok(run.steps.every((s) => s.status !== "error"), t.id);
  });
}

test("modèle « API privée avec clé » : une fois la clé choisie, elle part dans l'en-tête et n'apparaît pas dans le journal", async () => {
  const { workflowCredentials } = await import("../src/workflow-credentials.js");
  const cred = workflowCredentials.create(owner.id, { name: "GitHub test", host: "api.github.com", header: "Authorization", prefix: "Bearer", secret: "ghp_fictif_0123456789" });
  const t = WORKFLOW_TEMPLATES.find((x) => x.id === "api-key")!;
  const nodes = (t.nodes as WorkflowDraft["nodes"]).map((n) => n.id === "call" ? { ...n, config: { ...n.config, operation: { ...(n.config!.operation as object), credentialId: cred.id } } } : n);
  const seen: string[] = [];
  const spy = (async (url: string | URL, init?: RequestInit) => { seen.push(new Headers(init?.headers).get("authorization") ?? ""); return fetcher(url, init); }) as never;
  const run = await runWorkflow({ id: "tpl-key", ownerId: owner.id, version: 1, status: "draft", nodes, edges: t.edges }, owner.id, { source: "manual", revision: 1, fetcher: spy });
  assert.equal(run.status, "ok", run.error);
  assert.equal(seen[0], "Bearer ghp_fictif_0123456789");
  assert.ok(!JSON.stringify(run).includes("ghp_fictif_0123456789"), "la clé n'apparaît pas dans l'exécution");
});
