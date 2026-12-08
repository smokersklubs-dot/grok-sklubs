// « Constellation de l'équipe » (web/src/lib/constellation.ts, constellationDemo.ts): the layout is the same for the same
// team (whatever the order the bots come in, and whatever they are doing), nobody overlaps, the master sits in the
// centre; the lines are a tree (one parent per bot, all tied to the master, none crossing) plus short side lines
// between neighbours (every bot ≥ 2 lines, none crossing, none long); a packet's way along it;
// the filters match the sidebar's; the list alternative shows the same bots; links merge per pair; a live message finds
// its link; keyboard moves; badges; the model of each bot; the demo team is stable.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeOf, crosses, edgesOf, filterCounts, freshOf, layoutConstellation, listRows, matchesFilter, neighbour, routeOf, spacingOf, tieLimit, treeCrossings, treePath, MASTER_R, NODE_R, TIE_CAP } from "../src/lib/constellation.ts";
import { modelInfoOf } from "../src/lib/modelbrand.ts";
import { demoTeam, lookKey } from "../src/lib/constellationDemo.ts";

const team = demoTeam(150, "fr");
const input = team.bots.map((b) => ({ id: b.id, group: b.group, primary: b.primary }));
const order = team.groups.map((g) => g.id);

test("the same team always lands in the same place, whatever the order it comes in", () => {
  const a = layoutConstellation(input, order);
  const b = layoutConstellation([...input].reverse(), order);
  const c = layoutConstellation([...input].sort(() => 0.5 - Math.random()), order);
  assert.equal(a.nodes.size, 150);
  for (const [id, p] of a.nodes) {
    assert.deepEqual(b.nodes.get(id), p, id);
    assert.deepEqual(c.nodes.get(id), p, id);
  }
  assert.deepEqual(a.groups, b.groups);
});

test("the master bot is in the centre and bigger; nobody overlaps", () => {
  const { nodes } = layoutConstellation(input, order);
  assert.deepEqual(nodes.get(team.bots[0].id), { x: 0, y: 0, r: MASTER_R });
  const list = [...nodes.values()];
  let worst = Infinity;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y) - list[i].r - list[j].r;
    worst = Math.min(worst, d);
  }
  assert.ok(worst > -2, `two bots overlap by ${-worst}`);
  assert.ok(list.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test("no heaps: every bot stands on its own, well apart from all the others, with no team halo", () => {
  const { nodes, groups } = layoutConstellation(input, order);
  assert.deepEqual(groups, []);
  const list = [...nodes.values()];
  let worst = Infinity;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    worst = Math.min(worst, Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y) - list[i].r - list[j].r);
  }
  // At least about 1.5 bot widths of empty space between any two bots.
  assert.ok(worst >= NODE_R * 2.9, `two bots are only ${worst.toFixed(1)} apart`);
  // Spread wide, wider than tall: it fills a screen and runs past it.
  const xs = list.map((p) => p.x), ys = list.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  assert.ok(w > h && w > 1500, `web is ${w.toFixed(0)} × ${h.toFixed(0)}`);
});

test("lines: a tree — exactly one parent per bot but the master, every bot reachable from the master, stable", () => {
  const a = layoutConstellation(input, order), b = layoutConstellation([...input].reverse(), order);
  assert.deepEqual(a.tree, b.tree);
  const master = team.bots[0].id;
  assert.equal(a.tree.length, 149, "one line per bot but the master: no decorative extra lines");
  const parent = new Map();
  for (const [p, c] of a.tree) {
    assert.ok(a.nodes.has(p) && a.nodes.has(c) && p !== c);
    assert.ok(!parent.has(c), `${c} has two parents`);
    parent.set(c, p);
  }
  assert.ok(!parent.has(master), "the master hangs from nobody");
  for (const bot of team.bots) {
    if (bot.id === master) continue;
    // Up the tree, always towards the centre, ends at the master.
    let cur = bot.id, steps = 0;
    while (cur !== master) {
      const up = parent.get(cur);
      assert.ok(up, `${bot.id} is not tied to the master`);
      const d = (id) => Math.hypot(a.nodes.get(id).x, a.nodes.get(id).y);
      assert.ok(d(up) < d(cur), `${cur} hangs from ${up}, farther from the centre`);
      cur = up;
      assert.ok(++steps < 150);
    }
  }
  assert.ok(a.tree.filter(([p]) => p === master).length >= 4, "the master holds the first ring");
});

test("lines: no two lines of the structure cross, whatever the size of the team", () => {
  for (const n of [8, 30, 60, 120, 150, 260]) {
    const t2 = demoTeam(n, "en");
    const l = layoutConstellation(t2.bots.map((b) => ({ id: b.id, group: b.group, primary: b.primary })), t2.groups.map((g) => g.id));
    assert.equal(treeCrossings(l.tree, l.nodes), 0, `${n} bots`);
    assert.equal(l.tree.length, n - 1);
  }
  assert.equal(crosses({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }), true);
  assert.equal(crosses({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 10 }, { x: 20, y: 0 }), false, "a shared end is not a crossing");
});

test("the web: short side lines tie neighbours, every bot has at least two lines, nothing crosses, nothing long", () => {
  for (const n of [8, 30, 60, 120, 150, 260]) {
    const t2 = demoTeam(n, "en");
    const l = layoutConstellation(t2.bots.map((b) => ({ id: b.id, group: b.group, primary: b.primary })), t2.groups.map((g) => g.id));
    const all = [...l.tree, ...l.ties];
    assert.equal(treeCrossings(all, l.nodes), 0, `${n} bots: no two lines of the whole web cross`);
    const keys = all.map(([a, b]) => (a < b ? `${a}|${b}` : `${b}|${a}`));
    assert.equal(new Set(keys).size, keys.length, "no line twice");
    const pts = [...l.nodes].map(([id, p]) => ({ id, ...p }));
    const limit = tieLimit(pts), spacing = spacingOf(pts);
    for (const [a, b] of l.ties) {
      const d = Math.hypot(l.nodes.get(a).x - l.nodes.get(b).x, l.nodes.get(a).y - l.nodes.get(b).y);
      assert.ok(d <= limit({ id: a }, { id: b }) + 1e-6 && d <= TIE_CAP * spacing + 1e-6, `${n} bots: ${a}–${b} is ${(d / spacing).toFixed(2)} × the spacing`);
    }
    const degree = new Map();
    for (const [a, b] of all) { degree.set(a, (degree.get(a) ?? 0) + 1); degree.set(b, (degree.get(b) ?? 0) + 1); }
    const alone = t2.bots.filter((b) => (degree.get(b.id) ?? 0) < 2).map((b) => b.id);
    // Up to 150 bots (the size the app is built for), everyone is tied to at least two; past it, a rare bot at the thin
    // outer edge may keep one line rather than get a long or crossing one.
    if (n <= 150) assert.deepEqual(alone, [], `${n} bots`);
    else assert.ok(alone.length <= n * 0.01, `${n} bots: ${alone.length} with one line`);
  }
  const l = layoutConstellation(input, order), r = layoutConstellation([...input].reverse(), order);
  assert.deepEqual(l.ties, r.ties, "stable");
  assert.ok(l.ties.length > 40, "a web, not only spokes");
});

test("a packet's way along the tree: up to the bot both hang from, then down", () => {
  const tree = [["m", "a"], ["m", "b"], ["a", "a1"], ["a1", "a2"], ["b", "b1"]];
  assert.deepEqual(treePath(tree, "a2", "b1"), ["a2", "a1", "a", "m", "b", "b1"]);
  assert.deepEqual(treePath(tree, "a", "a2"), ["a", "a1", "a2"]);
  assert.deepEqual(treePath(tree, "a2", "a"), ["a2", "a1", "a"]);
  assert.deepEqual(treePath(tree, "m", "b1"), ["m", "b", "b1"]);
  assert.deepEqual(treePath(tree, "a", "zz"), []);
  const l = layoutConstellation(input, order);
  const way = treePath(l.tree, team.bots[40].id, team.bots[90].id);
  assert.equal(way[0], team.bots[40].id);
  assert.equal(way.at(-1), team.bots[90].id);
  const ties = new Set(l.tree.map(([p, c]) => `${p}>${c}`));
  for (let i = 1; i < way.length; i++) assert.ok(ties.has(`${way[i - 1]}>${way[i]}`) || ties.has(`${way[i]}>${way[i - 1]}`), "every step is a line of the tree");
});

test("the model of each bot: its family and provider's mark, read from the model's name first", () => {
  const m = (ref, provider = ref.split(":")[0], local = false) => modelInfoOf({ ref, provider, local });
  assert.deepEqual(m("claude-code:sonnet"), { brand: "claude", family: "Claude", local: false });
  assert.deepEqual(m("codex:default"), { brand: "openai", family: "GPT", local: false });
  assert.equal(m("up-x:anthropic/claude-sonnet", "OpenRouter").brand, "claude");
  assert.equal(m("up-x:openai/gpt-mini", "OpenRouter").brand, "openai");
  assert.equal(m("up-x:o9-mini", "OpenAI").brand, "openai");
  assert.equal(m("up-x:gemini-pro", "Google AI Studio").family, "Gemini");
  assert.equal(m("up-x:mistral-large-latest", "Mistral").brand, "mistral");
  assert.equal(m("xai:grok").family, "Grok");
  assert.equal(m("xai:latest").brand, "xai");
  assert.equal(m("up-x:deepseek-chat", "DeepSeek").brand, "deepseek");
  assert.equal(m("up-x:meta-llama/llama-instruct", "OpenRouter").brand, "llama");
  assert.equal(m("up-x:qwen/qwen-large", "OpenRouter").brand, "qwen");
  assert.deepEqual(m("up-x:llama", "Ollama (local)", true), { brand: "llama", family: "Llama", local: true });
  assert.deepEqual(m("up-x:phi-mini", "LM Studio (local)", true), { brand: "lmstudio", family: "phi-mini", local: true });
  assert.deepEqual(m("up-x:some-model", "My server"), { brand: "other", family: "Some-model", local: false });
  assert.equal(modelInfoOf(null), null);
  // The demo team thinks with several models.
  const brands = new Set(team.bots.map((b) => modelInfoOf(b.model)?.brand));
  assert.ok(brands.size >= 6, [...brands].join());
  assert.equal(modelInfoOf(team.bots[0].model).brand, "claude");
});

test("no master and one team: still a stable, non-overlapping layout", () => {
  const few = [{ id: "a", group: "none", primary: false }, { id: "b", group: "none", primary: false }, { id: "c", group: "none", primary: false }];
  const l1 = layoutConstellation(few, ["none"]), l2 = layoutConstellation([...few].reverse(), ["none"]);
  assert.deepEqual([...l1.nodes], [...l2.nodes]);
  assert.ok([...l1.nodes.values()].every((p) => p.r === NODE_R));
  assert.equal(layoutConstellation([], []).nodes.size, 0);
});

test("filters: the sidebar's Tous / T'attendent / Au travail / Au repos, plus a search on name and role", () => {
  const rows = [
    { name: "Ada", label: "Rédactrice", state: "working" },
    { name: "Béa", label: "Support client", state: "waiting" },
    { name: "Cid", label: "", state: "idle" },
  ];
  assert.deepEqual(rows.filter((r) => matchesFilter(r, "all", "")).length, 3);
  assert.deepEqual(rows.filter((r) => matchesFilter(r, "waiting", "")).map((r) => r.name), ["Béa"]);
  assert.deepEqual(rows.filter((r) => matchesFilter(r, "all", "redac")).map((r) => r.name), ["Ada"]);
  assert.deepEqual(rows.filter((r) => matchesFilter(r, "idle", "bea")).length, 0);
  assert.deepEqual(filterCounts(rows), { all: 3, waiting: 1, working: 1, idle: 1 });
});

test("the list alternative: the same bots, grouped like the map, master first, then who waits for you", () => {
  const rows = team.bots.map((b) => ({ id: b.id, name: b.name, label: b.label, state: b.state, speaking: b.speaking, task: b.task, group: b.group, primary: b.primary }));
  const all = listRows(rows, order, "all", "");
  assert.equal(all.reduce((a, g) => a + g.rows.length, 0), 150);
  assert.deepEqual(all.map((g) => g.group), order.filter((g) => rows.some((r) => r.group === g)));
  for (const g of all) {
    const ranks = g.rows.filter((r) => !r.primary).map((r) => ({ waiting: 0, working: 1, idle: 2 })[r.state]);
    assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), g.group);
  }
  const waiting = listRows(rows, order, "waiting", "");
  assert.equal(waiting.reduce((a, g) => a + g.rows.length, 0), filterCounts(rows).waiting);
  assert.ok(waiting.every((g) => g.rows.every((r) => r.state === "waiting")));
});

test("links: one edge per pair (kinds merged), only between bots shown; fresh ones after a reload", () => {
  const links = [
    { kind: "message", from: "a", to: "b", count: 2, lastAt: 10, roomId: null },
    { kind: "handoff", from: "b", to: "a", count: 1, lastAt: 20, roomId: null },
    { kind: "room", from: "a", to: "c", count: 3, lastAt: 5, roomId: "r1" },
    { kind: "message", from: "a", to: "z", count: 1, lastAt: 5, roomId: null },
  ];
  const edges = edgesOf(links, new Set(["a", "b", "c"]));
  assert.deepEqual(edges.map((e) => [e.id, e.kinds, e.count, e.lastAt]), [["a|b", ["message", "handoff"], 3, 20], ["a|c", ["room"], 3, 5]]);
  assert.deepEqual(freshOf(new Map(), [{ id: "x", lastAt: 9 }]), []);
  assert.deepEqual(freshOf(new Map([["x", 5], ["y", 9]]), [{ id: "x", lastAt: 9 }, { id: "y", lastAt: 9 }, { id: "n", lastAt: 1 }]).map((l) => l.id), ["x", "n"]);
  // A live message: its own link, or in a group chat the poster's links of that room.
  assert.deepEqual(routeOf(edges, "b", "a", null).map((h) => [h.edge.id, h.forward]), [["a|b", false]]);
  assert.deepEqual(routeOf(edges, "a", "r1", "r1").map((h) => [h.edge.id, h.forward]), [["a|c", true]]);
  assert.deepEqual(routeOf(edges, "c", "b", null), []);
});

test("keyboard: the nearest bot in the arrow's direction, staying put at the edge", () => {
  const pts = [{ id: "m", x: 0, y: 0 }, { id: "r", x: 50, y: 4 }, { id: "far", x: 200, y: 0 }, { id: "u", x: 3, y: -40 }, { id: "d", x: -2, y: 60 }];
  assert.equal(neighbour(pts, null, "right"), "m");
  assert.equal(neighbour(pts, "m", "right"), "r");
  assert.equal(neighbour(pts, "r", "right"), "far");
  assert.equal(neighbour(pts, "far", "right"), "far");
  assert.equal(neighbour(pts, "m", "up"), "u");
  assert.equal(neighbour(pts, "m", "down"), "d");
  assert.equal(neighbour([], null, "left"), null);
});

test("badges: the role read from the label in several languages, the master's star, a sparkle otherwise", () => {
  assert.equal(badgeOf("Anything", true), "star");
  assert.equal(badgeOf("Analyste SEO", false), "search");
  assert.equal(badgeOf("Support client", false), "chat");
  assert.equal(badgeOf("Comptabilité", false), "chart");
  assert.equal(badgeOf("Veille juridique", false), "shield");
  assert.equal(badgeOf("Developer", false), "terminal");
  assert.equal(badgeOf("Réseaux sociaux", false), "globe");
  assert.equal(badgeOf("营销", false), "target");
  assert.equal(badgeOf("", false), "sparkle");
});

test("the demo team (landing page, gallery) is the same every time and uses no real data", () => {
  const a = demoTeam(60, "en"), b = demoTeam(60, "en");
  assert.deepEqual(a, b);
  assert.equal(a.bots.length, 60);
  assert.equal(a.bots.filter((x) => x.primary).length, 1);
  assert.ok(a.bots.every((x) => x.id.startsWith("demo_")));
  assert.ok(a.links.every((l) => l.from.startsWith("demo_") && l.to.startsWith("demo_") && l.from !== l.to));
  assert.equal(new Set(a.links.map((l) => l.id)).size, a.links.length);
  assert.equal(lookKey(a.bots[1], 48), lookKey({ ...a.bots[1] }, 48));
  assert.notEqual(lookKey(a.bots[1], 48), lookKey(a.bots[1], 84));
});
