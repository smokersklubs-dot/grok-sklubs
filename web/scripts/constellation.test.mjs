// « Constellation de l'équipe » (web/src/lib/constellation.ts, constellationDemo.ts): the layout is the same for the same
// team (whatever the order the bots come in, and whatever they are doing), nobody overlaps, the master sits in the
// centre; the filters match the sidebar's; the list alternative shows the same bots; links merge per pair; a live
// message finds its link; keyboard moves; badges; the demo team is stable.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeOf, edgesOf, filterCounts, freshOf, layoutConstellation, listRows, matchesFilter, neighbour, routeOf, MASTER_R, NODE_R } from "../src/lib/constellation.ts";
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

test("the web ties every bot to the master, directly or through teammates, and is stable", () => {
  const a = layoutConstellation(input, order), b = layoutConstellation([...input].reverse(), order);
  assert.deepEqual(a.mesh, b.mesh);
  const master = team.bots[0].id;
  const next = new Map();
  for (const [x, y] of a.mesh) {
    assert.ok(a.nodes.has(x) && a.nodes.has(y) && x !== y);
    next.set(x, [...(next.get(x) ?? []), y]); next.set(y, [...(next.get(y) ?? []), x]);
  }
  const reached = new Set([master]), todo = [master];
  while (todo.length) for (const n of next.get(todo.pop()) ?? []) if (!reached.has(n)) { reached.add(n); todo.push(n); }
  assert.equal(reached.size, 150, "every bot is reachable from the master");
  assert.ok((next.get(master) ?? []).length >= 4, "the master holds the first ring");
  assert.ok(a.mesh.length > 150, "some bots hold on to two teammates: a network, not just spokes");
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
