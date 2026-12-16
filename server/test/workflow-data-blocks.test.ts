import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfdata-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

const { evaluateWorkflowData: raw, describeFields } = await import("../src/workflow-data.js");
const ev = (d: unknown, o: unknown) => { const v = raw(d, o); return typeof v === "string" ? v : JSON.parse(JSON.stringify(v)); };
const { fillJson, fillUrl } = await import("../src/workflow-http.js");
const { runWorkflow } = await import("../src/workflow-runner.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const orders = [
  { id: 1, client: "Ana", pays: "FR", total: 30, lignes: [{ sku: "A", qte: 1 }, { sku: "B", qte: 2 }] },
  { id: 2, client: "Bob", pays: "BE", total: 10, lignes: [{ sku: "A", qte: 5 }] },
  { id: 3, client: "Cléa", pays: "FR", total: 20, lignes: [] },
];

test("split out: one item per line, parent fields can be kept (n8n Split Out)", () => {
  const out = ev(orders, { kind: "split", path: "/lignes", keep: { commande: "/id", client: "/client" } }) as any[];
  assert.deepEqual(out, [
    { sku: "A", qte: 1, commande: 1, client: "Ana" },
    { sku: "B", qte: 2, commande: 1, client: "Ana" },
    { sku: "A", qte: 5, commande: 2, client: "Bob" },
  ]);
  assert.throws(() => ev(orders, { kind: "split", path: "/absent" }));
});

test("sort, limit, unique", () => {
  assert.deepEqual((ev(orders, { kind: "sort", path: "/total", order: "desc" }) as any[]).map((o) => o.id), [1, 3, 2]);
  assert.deepEqual((ev(orders, { kind: "sort", path: "/client" }) as any[]).map((o) => o.id), [1, 2, 3]);
  assert.deepEqual((ev(orders, { kind: "limit", count: 2 }) as any[]).map((o) => o.id), [1, 2]);
  assert.deepEqual((ev(orders, { kind: "limit", count: 1, from: "end" }) as any[]).map((o) => o.id), [3]);
  assert.deepEqual((ev(orders, { kind: "unique", path: "/pays" }) as any[]).map((o) => o.id), [1, 2]);
  assert.throws(() => ev(orders, { kind: "limit", count: 0 }));
  assert.throws(() => ev(orders, { kind: "sort", path: "/total", order: "up" }));
});

test("edit fields: add, rename, constants; keep=false drops the rest", () => {
  const out = ev(orders, { kind: "set", fields: { nom: "/client" }, constants: { source: "boutique" }, keep: false }) as any[];
  assert.deepEqual(out[0], { nom: "Ana", source: "boutique" });
  const kept = ev({ a: 1 }, { kind: "set", fields: { b: "/a" } });
  assert.deepEqual(kept, { a: 1, b: 1 });
  assert.throws(() => ev(orders, { kind: "set", fields: {} }));
  assert.throws(() => ev(orders, { kind: "set", fields: { __proto__: "/a", constructor: "/a" } }));
});

test("summarize: group + count/sum/avg/min/max, missing numbers give null", () => {
  const out = ev(orders, { kind: "summarize", groupBy: "/pays", aggregates: [{ name: "commandes", fn: "count" }, { name: "total", fn: "sum", path: "/total" }, { name: "moyenne", fn: "avg", path: "/total" }, { name: "max", fn: "max", path: "/total" }, { name: "x", fn: "sum", path: "/nope" }] }) as any[];
  assert.deepEqual(out, [
    { groupe: "FR", commandes: 2, total: 50, moyenne: 25, max: 30, x: null },
    { groupe: "BE", commandes: 1, total: 10, moyenne: 10, max: 10, x: null },
  ]);
  assert.deepEqual(ev(orders, { kind: "summarize", aggregates: [{ name: "n", fn: "count" }] }), [{ n: 3 }]);
});

test("format: readable table, list and template; pipes and new lines cannot break the table", () => {
  const t = ev(orders, { kind: "format", mode: "table", columns: { Client: "/client", Total: "/total" } }) as string;
  assert.equal(t.split("\n")[0], "| Client | Total |");
  assert.equal(t.split("\n")[2], "| Ana | 30 |");
  const auto = ev([{ a: "x|y\nz", b: 1 }], { kind: "format" }) as string;
  assert.equal(auto.split("\n")[2], "| x\\|y z | 1 |");
  const list = ev([{ a: 1, b: "t" }], { kind: "format", mode: "list" }) as string;
  assert.equal(list, "- a : 1\n- b : t");
  assert.equal(ev(orders, { kind: "format", mode: "text", template: "#{{/id}} {{/client}} ({{/inconnu}})" }), "#1 Ana ()\n#2 Bob ()\n#3 Cléa ()");
  assert.throws(() => ev(orders, { kind: "format", mode: "html" }));
});

test("field catalogue: paths, types and samples; the first item of a list stands for the list", () => {
  const f = describeFields({ client: "Ana", total: 30, lignes: [{ sku: "A" }], vide: null });
  assert.deepEqual(f.map((x) => [x.path, x.type]), [["/client", "texte"], ["/total", "nombre"], ["/lignes", "liste"], ["/lignes/0", "objet"], ["/lignes/0/sku", "texte"], ["/vide", "vide"]]);
  assert.equal(f[2]!.sample, "1 élément(s)");
  assert.ok(describeFields(Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["k" + i, i]))).length <= 40);
  assert.ok(!describeFields({ "a/b": 1 }).some((x) => x.path === "/a/b"), "slashes are escaped as ~1");
});

test("named references read any earlier step by its label, in URLs and JSON bodies", () => {
  const named = { "Commandes du jour": { id: 7, who: "Ana K" }, Autre: [1, 2] };
  assert.deepEqual(fillJson({ a: "{{@Commandes du jour/id}}", b: "n°{{ @Commandes du jour/id }} de {{@Commandes du jour/who}}" }, { id: 1 }, named), { a: 7, b: "n°7 de Ana K" });
  assert.equal(fillJson("{{/id}}", { id: 1 }, named), 1, "the plain pointer still reads the previous block");
  assert.equal(fillJson("{{@Inconnu/id}}", { id: 1 }, named), null);
  assert.equal(fillUrl("https://exemple.test/c/{{@Commandes du jour/who}}", {}, named), "https://exemple.test/c/Ana%20K");
  assert.throws(() => fillUrl("https://exemple.test/{{@Inconnu/x}}", {}, named));
  assert.equal(fillJson("{{@Commandes du jour/__proto__}}", {}, named), null);
});

test("a run chains the new blocks, shows readable text and stores the field catalogue per step", async () => {
  const owner = users.create("wf-data@example.test", "Owner", hashPassword("owner-password-1"), "fr");
  const d: WorkflowDraft = { id: "wf-data", ownerId: owner.id, version: 1, status: "draft", nodes: [
    { id: "t", kind: "trigger", label: "Départ", config: { input: orders } },
    { id: "s", kind: "action", label: "Lignes", config: { operation: { kind: "split", path: "/lignes", keep: { client: "/client" } } } },
    { id: "g", kind: "action", label: "Résumé", config: { operation: { kind: "summarize", groupBy: "/client", aggregates: [{ name: "pièces", fn: "sum", path: "/qte" }] } } },
    { id: "o", kind: "action", label: "Tri", config: { operation: { kind: "sort", path: "/pièces", order: "desc" } } },
    { id: "f", kind: "action", label: "Lisible", config: { operation: { kind: "format", mode: "table" } } },
    { id: "r", kind: "report", label: "Rapport" },
  ], edges: [["t", "s"], ["s", "g"], ["g", "o"], ["o", "f"], ["f", "r"]].map(([a, b], i) => ({ id: "e" + i, source: a!, target: b! })) };
  const run = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "ok", run.error);
  assert.match(JSON.parse(run.result!) as string, /^\| groupe \| pièces \|\n\| --- \| --- \|\n\| Bob \| 5 \|\n\| Ana \| 3 \|$/);
  const split = run.steps.find((s) => s.nodeId === "s")!;
  assert.ok(split.fields!.some((f) => f.path === "/0/sku" && f.type === "texte"));
  assert.ok(run.steps.every((s) => s.status === "ok" && Array.isArray(s.fields)));
});

test("a failing data block is an error with the block's name, never a silent empty result", async () => {
  const owner = users.create("wf-data2@example.test", "Owner", hashPassword("owner-password-1"), "fr");
  const d: WorkflowDraft = { id: "wf-data2", ownerId: owner.id, version: 1, status: "draft", nodes: [
    { id: "t", kind: "trigger", label: "Départ", config: { input: { a: 1 } } },
    { id: "s", kind: "action", label: "Tri", config: { operation: { kind: "sort", path: "/a" } } },
    { id: "r", kind: "report", label: "Rapport" },
  ], edges: [{ id: "e1", source: "t", target: "s" }, { id: "e2", source: "s", target: "r" }] };
  const run = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "error");
  assert.match(run.error, /Tri/);
  assert.equal(run.result, null);
});
