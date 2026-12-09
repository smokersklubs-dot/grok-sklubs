// Workflow Studio — the editor's pure logic (web/src/components/workflow/graph.ts): add / connect / delete / move,
// cycles and triggers refused, undo / redo, auto-layout, import / export, readiness issues, keyboard neighbours and the
// live run status of each node.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addNode, autoLayout, commit, connect, exportJson, fromDraft, importJson, issuesOf, liveEdges, moveNode, neighbour, nodeStatuses,
  redo, removeNodes, startHistory, toDraft, undo, updateNode,
} from "../src/components/workflow/graph.ts";

const empty = () => ({ name: "Test", nodes: [], edges: [] });
function sample() {
  let g = empty();
  g = addNode(g, "trigger.manual", { label: "Start", id: "t" }).graph;
  g = addNode(g, "agent.ask", { label: "Ask", id: "a", after: "t" }).graph;
  g = addNode(g, "human.approval", { label: "OK?", id: "h", after: "a" }).graph;
  return g;
}

test("adding after a node connects it and places it to the right", () => {
  const g = sample();
  assert.equal(g.nodes.length, 3);
  assert.deepEqual(g.edges.map((e) => [e.source, e.target]), [["t", "a"], ["a", "h"]]);
  assert.ok(g.nodes[1].position.x > g.nodes[0].position.x);
  assert.equal(g.nodes[2].config.message, "Valider avant de continuer ?", "new nodes get their default config");
});

test("a second trigger, a cycle, a self-edge, an edge into the trigger and a duplicate are refused", () => {
  const g = sample();
  assert.equal(addNode(g, "trigger.schedule", { label: "x" }).error, "trigger");
  assert.equal(connect(g, "h", undefined, "t").error, "intoTrigger");
  assert.equal(connect(g, "h", undefined, "a").error, "cycle");
  assert.equal(connect(g, "a", undefined, "a").error, "self");
  assert.equal(connect(g, "t", undefined, "a").error, "duplicate");
  assert.equal(connect(g, "a", "nope", "h").error, "handle");
});

test("a condition connects from its true / false outputs; a switch loses edges of removed cases", () => {
  let g = sample();
  g = addNode(g, "logic.condition", { label: "If", id: "c" }).graph;
  assert.ok(!connect(g, "a", undefined, "c").error);
  g = connect(g, "a", undefined, "c").graph;
  g = addNode(g, "report.summary", { label: "R", id: "r" }).graph;
  const r = connect(g, "c", "false", "r");
  assert.equal(r.graph.edges.at(-1).sourceHandle, "false");
  g = addNode(r.graph, "logic.switch", { label: "S", id: "s" }).graph;
  g = connect(g, "h", undefined, "s").graph;
  g = addNode(g, "data.set", { label: "D", id: "d" }).graph;
  g = connect(g, "s", "case_1", "d").graph;
  assert.ok(g.edges.some((e) => e.source === "s" && e.sourceHandle === "case_1"));
  g = updateNode(g, "s", { config: { value: "x", cases: ["only"] } });
  assert.ok(!g.edges.some((e) => e.source === "s" && e.sourceHandle === "case_1"));
});

test("delete removes the node and its edges; move rounds the position", () => {
  let g = removeNodes(sample(), ["a"]);
  assert.deepEqual(g.nodes.map((n) => n.id), ["t", "h"]);
  assert.equal(g.edges.length, 0);
  g = moveNode(g, "h", { x: 10.6, y: -3.2 });
  assert.deepEqual(g.nodes[1].position, { x: 11, y: -3 });
});

test("undo / redo walk the history and a new edit clears the redo list", () => {
  const g0 = sample();
  let h = startHistory(g0);
  h = commit(h, removeNodes(g0, ["h"]));
  h = commit(h, removeNodes(h.present, ["a"]));
  assert.equal(h.present.nodes.length, 1);
  h = undo(h); assert.equal(h.present.nodes.length, 2);
  h = undo(h); assert.equal(h.present.nodes.length, 3);
  h = undo(h); assert.equal(h.present.nodes.length, 3, "nothing more to undo");
  h = redo(h); assert.equal(h.present.nodes.length, 2);
  h = commit(h, moveNode(h.present, "t", { x: 5, y: 5 }));
  assert.equal(h.future.length, 0);
});

test("auto-layout puts each node one column after its parents", () => {
  const g = autoLayout(sample());
  const x = Object.fromEntries(g.nodes.map((n) => [n.id, n.position.x]));
  assert.ok(x.t < x.a && x.a < x.h);
});

test("export then import gives the same graph; bad files are refused", () => {
  const g = sample();
  const back = importJson(exportJson(g));
  assert.ok("graph" in back);
  assert.deepEqual(back.graph.nodes.map((n) => n.id), g.nodes.map((n) => n.id));
  assert.deepEqual(importJson("{"), { error: "json" });
  assert.deepEqual(importJson(JSON.stringify({ format: "other" })), { error: "format" });
  const unknown = JSON.parse(exportJson(g)); unknown.nodes[0].type = "evil.exec";
  assert.deepEqual(importJson(JSON.stringify(unknown)), { error: "type" });
});

test("draft round trip keeps types, handles and positions", () => {
  const g = sample();
  const d = toDraft(g, { id: "wf_1", ownerId: "u1" });
  assert.equal(d.nodes[1].kind, "agent");
  assert.equal(d.status, "draft");
  const again = fromDraft(d);
  assert.deepEqual(again.nodes.map((n) => n.type), ["trigger.manual", "agent.ask", "human.approval"]);
  // A PR #128 draft (kinds only, no positions) is typed and laid out.
  const legacy = fromDraft({ id: "w", ownerId: "u", version: 1, status: "draft", nodes: [{ id: "s", kind: "trigger", label: "S" }, { id: "x", kind: "approval", label: "A" }], edges: [{ id: "e", source: "s", target: "x" }] });
  assert.equal(legacy.nodes[1].type, "human.approval");
  assert.ok(Number.isFinite(legacy.nodes[1].position.x));
});

test("issues: missing companion and unreachable nodes block running", () => {
  let g = sample();
  g = addNode(g, "report.summary", { label: "Alone", id: "z" }).graph;
  const issues = issuesOf(g);
  assert.ok(issues.some((i) => i.nodeId === "a" && i.field === "botId" && i.problem === "required"));
  assert.ok(issues.some((i) => i.nodeId === "z" && i.problem === "unreachable"));
  assert.ok(issuesOf(empty()).some((i) => i.problem === "noTrigger"));
});

test("arrow keys move the focus to the nearest node in that direction", () => {
  const g = autoLayout(sample());
  assert.equal(neighbour(g, "t", "right"), "a");
  assert.equal(neighbour(g, "a", "left"), "t");
  assert.equal(neighbour(g, "t", "left"), null);
});

test("live run: node statuses aggregate loop iterations and edges animate toward running steps", () => {
  const s = nodeStatuses([{ nodeId: "t", status: "completed" }, { nodeId: "a", status: "running" }, { nodeId: "b", status: "completed" }, { nodeId: "b", status: "waiting_approval" }]);
  assert.equal(s.get("t"), "done");
  assert.equal(s.get("a"), "running");
  assert.equal(s.get("b"), "waiting");
  const live = liveEdges(sample(), s);
  assert.equal(live.size, 1);
});
