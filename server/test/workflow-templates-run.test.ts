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

test("modèles de données : les résultats sont exacts, pas seulement « ok »", async () => {
  const out: Record<string, string> = {};
  for (const id of ["dedupe-contacts", "sales-by-country", "price-ttc", "top-clients", "clean-names", "sales-text"]) {
    const t = WORKFLOW_TEMPLATES.find((x) => x.id === id)!;
    const run = await runWorkflow({ id: "tpl-" + id, ownerId: owner.id, version: 1, status: "draft", nodes: t.nodes as WorkflowDraft["nodes"], edges: t.edges }, owner.id, { source: "manual", revision: 1, fetcher });
    assert.equal(run.status, "ok", `${id} : ${run.error}`);
    out[id] = run.result!;
  }
  const dedupe = JSON.parse(out["dedupe-contacts"]!) as string;
  assert.ok(dedupe.includes("lea@example.test") && dedupe.includes("hugo@example.test"));
  assert.equal(dedupe.split("lea@example.test").length - 1, 1, "l'e-mail en double n'apparaît qu'une fois");
  const byCountry = JSON.parse(out["sales-by-country"]!) as string;
  assert.match(byCountry, /FR/); assert.match(byCountry, /50/); assert.match(byCountry, /BE/);
  const ttc = JSON.parse(out["price-ttc"]!) as string;
  assert.match(ttc, /15/); assert.match(ttc, /1\.19/);
  const top = JSON.parse(out["top-clients"]!) as string;
  assert.ok(top.indexOf("Inès") < top.indexOf("Léa") && top.indexOf("Léa") < top.indexOf("Tom") && !top.includes("Hugo"), "classé du plus au moins dépensé, 3 premiers");
  const clean = JSON.parse(out["clean-names"]!) as { nom: string; email: string }[];
  assert.deepEqual(clean, [{ nom: "Léa Martin", email: "lea@example.test" }, { nom: "Hugo", email: "hugo@example.test" }]);
  assert.equal(JSON.parse(out["sales-text"]!), "3 commande(s) pour 60 € au total.");
});
