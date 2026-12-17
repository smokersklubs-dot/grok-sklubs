import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfq-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

const { runWorkflow } = await import("../src/workflow-runner.js");
const { workflowCredentials } = await import("../src/workflow-credentials.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("q-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const KEY = "k_fictive/0123+456=";
const seen: string[] = [];
const fetcher = (async (url: string | URL) => { seen.push(String(url)); return new Response(JSON.stringify({ ok: true, echo: String(url) }), { status: 200, headers: { "content-type": "application/json" } }); }) as never;
const graph = (url: string, credentialId: string): WorkflowDraft => ({ id: "wq", ownerId: owner.id, version: 1, status: "draft",
  nodes: [{ id: "t", kind: "trigger", label: "Départ", config: { input: {} } }, { id: "c", kind: "action", label: "Appel", config: { operation: { kind: "http", method: "GET", url, retries: 0, credentialId } } }, { id: "r", kind: "report", label: "Rapport" }],
  edges: [{ id: "e1", source: "t", target: "c" }, { id: "e2", source: "c", target: "r" }] });

test("une clé en paramètre est ajoutée à l'adresse et masquée partout dans l'exécution", async () => {
  const cred = workflowCredentials.create(owner.id, { name: "Météo", host: "api.example.test", location: "query", header: "apikey", secret: KEY });
  assert.equal(cred.location, "query");
  const run = await runWorkflow(graph("https://api.example.test/v1/x?q=1", cred.id), owner.id, { source: "manual", revision: 1, fetcher });
  assert.equal(run.status, "ok", run.error);
  const u = new URL(seen[0]!);
  assert.equal(u.searchParams.get("apikey"), KEY);
  assert.equal(u.searchParams.get("q"), "1");
  const dump = JSON.stringify(run);
  assert.ok(!dump.includes(KEY) && !dump.includes(encodeURIComponent(KEY)), "ni la clé ni sa forme encodée dans l'exécution");
  assert.ok(!JSON.stringify(workflowCredentials.list(owner.id)).includes("0123"), "la liste ne montre pas la clé");
});

test("une clé en paramètre ne part que vers son propre site", async () => {
  const cred = workflowCredentials.create(owner.id, { name: "Autre", host: "api.example.test", location: "query", header: "key", secret: KEY });
  seen.length = 0;
  const run = await runWorkflow(graph("https://evil.example.test/x", cred.id), owner.id, { source: "manual", revision: 1, fetcher });
  assert.equal(run.status, "error");
  assert.equal(seen.length, 0);
});

test("refus : emplacement inconnu, nom de paramètre invalide, préfixe avec un paramètre ; les clés en en-tête restent inchangées", () => {
  const base = { name: "x", host: "api.example.test", secret: "abcd1234" };
  assert.throws(() => workflowCredentials.create(owner.id, { ...base, location: "cookie", header: "a" }), /en-tête ou dans l'adresse/);
  assert.throws(() => workflowCredentials.create(owner.id, { ...base, location: "query", header: "a b" }), /paramètre/);
  assert.throws(() => workflowCredentials.create(owner.id, { ...base, location: "query", header: "a", prefix: "Bearer" }), /préfixe/);
  const h = workflowCredentials.create(owner.id, { ...base, header: "X-Api-Key" });
  assert.equal(h.location, "header");
});
