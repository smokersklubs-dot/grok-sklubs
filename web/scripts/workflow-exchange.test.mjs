import assert from "node:assert/strict";
import { test } from "node:test";
import { exportWorkflow, importWorkflow } from "../src/components/workflowExchange.ts";

const draft = {
  id: "wf_old", ownerId: "owner-a", version: 1, status: "draft",
  nodes: [
    { id: "t", kind: "trigger", label: "Départ", config: { input: { a: 1 } } },
    { id: "h", kind: "action", label: "Envoi", agentId: "bot-1", config: { pinned: { email: "prive@example.test" }, onError: "continue", operation: { kind: "http", method: "POST", url: "https://api.example.test/x", credentialId: "cred-secret" } } },
  ],
  edges: [{ id: "e0", source: "t", target: "h" }],
};

test("l'export retire clé enregistrée, données épinglées et agent, et garde le reste", () => {
  const text = exportWorkflow(draft);
  assert.ok(!text.includes("cred-secret") && !text.includes("prive@example.test") && !text.includes("bot-1") && !text.includes("owner-a"));
  const back = JSON.parse(text);
  assert.equal(back.format, "sklubot-workflow");
  assert.equal(back.nodes[1].config.onError, "continue");
  assert.equal(back.nodes[1].config.operation.url, "https://api.example.test/x");
  assert.deepEqual(draft.nodes[1].config.pinned, { email: "prive@example.test" }, "le brouillon d'origine n'est pas modifié");
});

test("aller-retour : l'import crée un nouveau brouillon pour le compte courant", () => {
  const d = importWorkflow(exportWorkflow(draft), "owner-b");
  assert.equal(d.ownerId, "owner-b");
  assert.notEqual(d.id, "wf_old");
  assert.match(d.id, /^wf_/);
  assert.equal(d.nodes.length, 2);
  assert.deepEqual(d.edges, draft.edges);
});

test("l'import refuse un fichier illisible, sans workflow, d'un autre format ou trop gros", () => {
  assert.throws(() => importWorkflow("pas du json", "o"), /JSON|json/i);
  assert.throws(() => importWorkflow('{"x":1}', "o"), /workflow/i);
  assert.throws(() => importWorkflow('{"format":"autre","nodes":[],"edges":[]}', "o"), /format/i);
  assert.throws(() => importWorkflow(" ".repeat(500_001), "o"), /large|volumineux/i);
});


test("artifact records require re-binding a private creation after export or import",()=>{
 const privateDraft={...draft,nodes:[draft.nodes[0],{...draft.nodes[1],config:{operation:{kind:"artifact_record",mode:"get",pageToken:"private-token-fixture",collection:"contacts",keyPath:"/id"}}}]};
 const text=exportWorkflow(privateDraft);assert.ok(!text.includes("private-token-fixture"));assert.equal(JSON.parse(text).nodes[1].config.operation.pageToken,"");
 const imported=importWorkflow(JSON.stringify({nodes:privateDraft.nodes,edges:privateDraft.edges}),"owner-b");assert.equal(imported.nodes[1].config.operation.pageToken,"");assert.equal(privateDraft.nodes[1].config.operation.pageToken,"private-token-fixture");
});
