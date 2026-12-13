// Accueil (src/lib/home.ts): decisions first, then incidents, missions, results, the team; every need of the day is
// placed; each decision keeps its exact message link; nothing is invented when the data is missing.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildHome, filledSections, HOME_SECTIONS, NEED_GROUP } from "../src/lib/home.ts";

const need = (kind, at, extra = {}) => ({ kind, botId: "b1", botName: "Ada", title: kind, detail: "", at, link: { kind: "row", botId: "b1", seq: at }, ...extra });
const card = (botId, state, extra = {}) => ({
  botId, name: botId.toUpperCase(), label: "", primary: false, state, mission: null, missions: 0, lastResult: null, lastActivityAt: 0, incidents: 0, incidentsWaiting: 0, ...extra,
});
const report = (needs, done = [], limits = []) => ({ needs, done, limits, cost: { usd: 1.5, estimatedUsd: 0.25, turns: 12 } });

test("the page's order: decisions, incidents, missions, results, team", () => {
  assert.deepEqual([...HOME_SECTIONS], ["decisions", "incidents", "missions", "results", "team"]);
});

test("every kind of need of the day is either a decision or an incident", () => {
  const kinds = ["approval", "question", "cap", "spend", "paused", "stalled", "silent", "continue", "routine", "connector", "disk", "takeover", "secret", "uncertain", "goal", "review", "plan", "incident", "failure"];
  for (const k of kinds) assert.ok(NEED_GROUP[k] === "decision" || NEED_GROUP[k] === "incident", k);
  assert.equal(NEED_GROUP.approval, "decision");
  assert.equal(NEED_GROUP.question, "decision");
  assert.equal(NEED_GROUP.failure, "incident");
  assert.equal(NEED_GROUP.cap, "incident", "a cap reached is an incident (budget)");
  assert.equal(NEED_GROUP.plan, "incident");
});

test("decisions come first: approvals before questions before the rest, the oldest waiting first; each keeps its exact message", () => {
  const m = buildHome(report([need("goal", 1), need("question", 5), need("failure", 2), need("approval", 9), need("approval", 3, { link: { kind: "row", botId: "b1", seq: 42, thread: 40 } })]), []);
  assert.deepEqual(m.decisions.map((n) => `${n.kind}@${n.at}`), ["approval@3", "approval@9", "question@5", "goal@1"]);
  assert.deepEqual(m.decisions[0].link, { kind: "row", botId: "b1", seq: 42, thread: 40 }, "the exact message and thread");
  assert.deepEqual(m.incidents.map((i) => i.need?.kind), ["failure"]);
  assert.equal(filledSections(m)[0], "decisions");
});

test("incidents: a plan or a cap first, a subscription at its limit, a bot in error not already named", () => {
  const cards = [card("a", "error", { incidentsWaiting: 2 }), card("b1", "error"), card("c", "working")];
  const m = buildHome(report([need("routine", 1), need("cap", 2), need("plan", 3)], [], [{ engine: "codex", until: 99, since: 1, source: "event", bots: 2, queued: 0 }]), cards);
  assert.deepEqual(m.incidents.map((i) => i.kind === "need" ? i.need.kind : i.kind === "bot" ? `bot:${i.botId}` : `limit:${i.engine}`), ["limit:codex", "plan", "cap", "routine", "bot:a"]);
  const bot = m.incidents.find((i) => i.kind === "bot");
  assert.equal(bot.incidents, 2);
});

test("missions in progress (newest first) and recent results (newest first, at most six)", () => {
  const link = { kind: "bot", botId: "x" };
  const cards = [
    card("a", "working", { mission: { kind: "goal", title: "Old", since: 1, link }, missions: 2 }),
    card("b", "working", { mission: { kind: "task", title: "New", since: 5, link }, missions: 1 }),
    card("c", "idle"),
  ];
  const done = [{ botId: "a", botName: "A", shared: false, minutes: 0, items: Array.from({ length: 8 }, (_, i) => ({ kind: "task", at: i, title: `r${i}`, detail: "", count: 1, counted: 1, minutes: 1, link: null })) }];
  const m = buildHome(report([], done), cards);
  assert.deepEqual(m.missions.map((x) => x.title), ["New", "Old"]);
  assert.equal(m.missions[1].count, 2);
  assert.deepEqual(m.results.map((r) => r.title), ["r7", "r6", "r5", "r4", "r3", "r2"]);
});

test("without results today, each bot's last result of the week stands in; the team shows who needs you first", () => {
  const link = { kind: "bot", botId: "x" };
  const cards = [card("a", "idle", { lastResult: { kind: "task", title: "Done A", detail: "", at: 3, link } }), card("b", "waiting"), card("c", "error"), card("d", "working")];
  const m = buildHome(report([]), cards);
  assert.deepEqual(m.results.map((r) => r.title), ["Done A"]);
  assert.deepEqual(m.team.map((c) => c.botId), ["b", "c", "d", "a"]);
});

test("missing data is empty, not invented; the cost is a detail of the page", () => {
  const m = buildHome(null, null);
  assert.deepEqual(filledSections(m), []);
  assert.equal(m.cost, null);
  assert.deepEqual(buildHome(report([]), []).cost, { usd: 1.5, estimatedUsd: 0.25, turns: 12 });
});

test("the page renders decisions before everything else and opens each at its message", () => {
  const view = readFileSync(new URL("../src/components/HomeView.tsx", import.meta.url), "utf8");
  // X-Field (the owner's mockup): decisions, incidents, then beside them the team; the missions and results below.
  const order = ['id="decisions"', 'id="incidents"', 'id="team"', 'id="missions"', 'id="results"'].map((s) => view.indexOf(s));
  assert.ok(order.every((i) => i > 0), "every section is there");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in the page's order");
  assert.match(readFileSync(new URL("../src/components/TodayView.tsx", import.meta.url), "utf8"), /s\.jumpTo\(link\.botId, link\.seq\)/, "a need opens its exact message");
  assert.match(readFileSync(new URL("../src/components/HomeXField.tsx", import.meta.url), "utf8"), /onClick=\{\(\) => openLink\(need\.link\)\}/, "a decision row opens it through TodayView's openLink");
  assert.match(readFileSync(new URL("../src/components/InboxView.tsx", import.meta.url), "utf8"), /s\.jumpTo\(i\.botId, i\.seq\)/, "« Décisions » opens the exact message too");
});
