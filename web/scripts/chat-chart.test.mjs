// « Graphiques dans les réponses » (lib/chartspec.ts, components/ChatChart.tsx, docs/GRAPHIQUES.md): ```chart blocks
// are found in a reply (an unclosed one stays text, one inside another code block is left alone), each block's JSON is
// checked (types, sizes, finite numbers, dates) with a reason when refused, and the scale and pie helpers are sound.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { arcPath, isoDay, niceScale, parseChart, pieSlices, splitCharts } from "../src/lib/chartspec.ts";

const BAR = JSON.stringify({ type: "bar", title: "Ventes", x: "Jour", y: "€", labels: ["Lun", "Mar", "Mer"], series: [{ name: "2026", values: [120, 180.5, "90"] }] });

test("splitCharts: text, chart, text; unclosed and nested blocks stay Markdown", () => {
  const msg = `Voici :\n\n\`\`\`chart\n${BAR}\n\`\`\`\n\nEt voilà.`;
  const parts = splitCharts(msg);
  assert.deepEqual(parts.map((p) => p.kind), ["md", "chart", "md"]);
  assert.equal(parts[1].source, BAR);
  assert.deepEqual(splitCharts("pas de graphique"), [{ kind: "md", text: "pas de graphique" }]);
  assert.deepEqual(splitCharts("```chart\n{\"type\":").map((p) => p.kind), ["md"], "still streaming: shown as text");
  const nested = "````markdown\n```chart\n{}\n```\n````";
  assert.deepEqual(splitCharts(nested).map((p) => p.kind), ["md"], "an example inside another code block is not drawn");
  assert.deepEqual(splitCharts("~~~chart\n{}\n~~~").map((p) => p.kind), ["chart"]);
  assert.equal(splitCharts("```chart\n{}\n```\n```chart\n{}\n```").filter((p) => p.kind === "chart").length, 2);
});

test("parseChart: line and bar", () => {
  const r = parseChart(BAR);
  assert.ok("ok" in r);
  assert.deepEqual(r.ok.series[0].values, [120, 180.5, 90]);
  assert.equal(r.ok.x, "Jour");
  assert.ok("ok" in parseChart(JSON.stringify({ type: "line", labels: ["a", "b"], values: [1, 2] })), "values is a single series");
  assert.equal(parseChart("{nope").error.code, "json");
  assert.equal(parseChart("[1,2]").error.code, "json");
  assert.equal(parseChart(JSON.stringify({ type: "radar", labels: ["a"], values: [1] })).error.code, "type");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: [], values: [] })).error.code, "labels");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: ["a", "b"], values: [1] })).error.code, "values");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: ["a"], values: [Infinity] })).error.code, "values", "Infinity becomes null in JSON: refused");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: ["a"], values: ["x"] })).error.code, "values");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: ["a"], series: [1, 2, 3, 4, 5].map((n) => ({ values: [n] })) })).error.code, "series");
  assert.equal(parseChart(JSON.stringify({ type: "bar", labels: Array.from({ length: 25 }, (_, i) => `${i}`), values: Array(25).fill(1) })).error.code, "labels");
  assert.equal(parseChart("x".repeat(9000)).error.code, "size");
  const html = parseChart(JSON.stringify({ type: "bar", title: "<img src=x onerror=alert(1)>", labels: ["<b>a</b>"], values: [1] }));
  assert.equal(html.ok.title, "<img src=x onerror=alert(1)>", "kept as text: React draws it as text");
});

test("parseChart: pie, donut and gantt", () => {
  const pie = parseChart(JSON.stringify({ type: "donut", title: "Canaux", labels: ["Site", "Boutique"], values: [60, 40], unit: "%" }));
  assert.ok("ok" in pie && pie.ok.type === "donut");
  assert.equal(parseChart(JSON.stringify({ type: "pie", labels: ["a", "b"], values: [-1, 2] })).error.code, "values");
  assert.equal(parseChart(JSON.stringify({ type: "pie", labels: ["a"], values: [0] })).error.code, "values");
  assert.equal(parseChart(JSON.stringify({ type: "pie", labels: Array.from({ length: 9 }, (_, i) => `${i}`), values: Array(9).fill(1) })).error.code, "slices");
  const g = parseChart(JSON.stringify({ type: "gantt", title: "Lancement", tasks: [{ name: "Maquette", start: "2026-12-01", end: "2026-12-05" }, { name: "Site", start: "2026-12-06", end: "2026-12-20", done: true }] }));
  assert.ok("ok" in g && g.ok.tasks.length === 2 && g.ok.tasks[1].done);
  assert.equal(g.ok.tasks[0].end - g.ok.tasks[0].start, 5 * 86_400_000, "the end day is included");
  assert.equal(parseChart(JSON.stringify({ type: "gantt", tasks: [{ name: "x", start: "2026-02-30", end: "2026-03-01" }] })).error.code, "dates");
  assert.equal(parseChart(JSON.stringify({ type: "gantt", tasks: [{ name: "x", start: "2026-03-02", end: "2026-03-01" }] })).error.code, "dates");
  assert.equal(parseChart(JSON.stringify({ type: "gantt", tasks: [{ name: "x", start: "2020-01-01", end: "2026-03-01" }] })).error.detail, "span");
  assert.equal(parseChart(JSON.stringify({ type: "gantt", tasks: [] })).error.code, "tasks");
  assert.equal(isoDay("2026-12-07"), Date.UTC(2026, 11, 7));
  assert.equal(isoDay("07/12/2026"), null);
});

test("helpers: a round scale that holds the data and zero; pie slices add up", () => {
  const s = niceScale(12, 187);
  assert.equal(s.lo, 0);
  assert.ok(s.hi >= 187 && s.values.includes(0) && s.values.at(-1) === s.hi);
  const neg = niceScale(-30, 40);
  assert.ok(neg.lo <= -30 && neg.hi >= 40);
  const sl = pieSlices([1, 1, 2]);
  assert.equal(sl.at(-1).end.toFixed(6), (2 * Math.PI).toFixed(6));
  assert.deepEqual(sl.map((x) => x.share), [0.25, 0.25, 0.5]);
  assert.match(arcPath(50, 50, 40, 0, 0, Math.PI), /^M50 50 L50\.00 10\.00 A40 40 0 0 1/);
  assert.match(arcPath(50, 50, 40, 20, 0, 2 * Math.PI), /A20 20 0 1 0/, "a full ring still draws");
});
