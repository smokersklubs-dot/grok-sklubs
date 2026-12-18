// The landing page's team network layout (web/src/components/landing/networkLayout.ts), pure: the same stage always gives
// the same picture; every node sits inside the stage and away from its neighbours; the team lead is in the middle and
// biggest; the model hubs are spread out and are not the lead; every link joins two different nodes once; every node
// can be reached from the lead (a mission cascades to the whole team); each companion has a hub as its « brain »; the
// curve helper starts and ends on its two nodes.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { countsFor, curvePoint, layoutNetwork, levels } from "../src/components/landing/networkLayout.ts";

const STAGES = [[340, 460], [600, 560], [720, 560], [760, 720], [1100, 720]];

test("the same stage always lands the same way", () => {
  for (const [w, h] of STAGES) assert.deepEqual(layoutNetwork(w, h), layoutNetwork(w, h));
});

test("the counts follow the width, and the hubs are models, not the lead", () => {
  for (const [w, h] of STAGES) {
    const lay = layoutNetwork(w, h);
    const c = countsFor(w);
    assert.equal(lay.points.length, c.bots + c.models);
    assert.equal(lay.models.length, c.models);
    assert.equal(new Set(lay.models).size, c.models, "no hub picked twice");
    assert.ok(!lay.models.includes(0), "the lead is not a hub");
  }
});

test("nodes stay inside the stage and do not pile on each other; the lead is central and biggest", () => {
  for (const [w, h] of STAGES) {
    const lay = layoutNetwork(w, h);
    for (const p of lay.points) {
      assert.ok(p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h, `inside ${w}×${h}: ${p.x},${p.y}`);
    }
    let min = Infinity;
    for (let i = 0; i < lay.points.length; i++) for (let j = i + 1; j < lay.points.length; j++) {
      min = Math.min(min, Math.hypot(lay.points[i].x - lay.points[j].x, lay.points[i].y - lay.points[j].y));
    }
    assert.ok(min > lay.unit * 0.45, `${w}×${h}: closest pair ${min.toFixed(1)} px apart (unit ${lay.unit.toFixed(1)})`);
    assert.equal(lay.points[0].x, w / 2);
    assert.equal(Math.max(...lay.sizes), lay.sizes[0]);
  }
});

test("links are distinct pairs, the graph is connected from the lead, every companion has a brain", () => {
  for (const [w, h] of STAGES) {
    const lay = layoutNetwork(w, h);
    const seen = new Set();
    for (const l of lay.links) {
      assert.notEqual(l.a, l.b);
      assert.ok(l.a < l.b);
      const k = `${l.a}-${l.b}`;
      assert.ok(!seen.has(k), `link ${k} once`);
      seen.add(k);
      assert.ok(lay.adj[l.a].includes(l.b) && lay.adj[l.b].includes(l.a));
    }
    const lv = levels(lay.adj);
    assert.ok(lv.every((d) => Number.isFinite(d)), `${w}×${h}: every node reachable from the lead`);
    lay.brain.forEach((b, i) => assert.ok(lay.models.includes(i) ? b === -1 : lay.models.includes(b), `node ${i} brain`));
  }
});

test("levels and curves", () => {
  assert.deepEqual(levels([[1], [0, 2], [1], []]), [0, 1, 2, Infinity]);
  const A = { x: 0, y: 0 }, B = { x: 100, y: 0 };
  assert.deepEqual([curvePoint(A, B, 0.2, 0).x, curvePoint(A, B, 0.2, 0).y], [0, 0]);
  assert.deepEqual([curvePoint(A, B, 0.2, 1).x, curvePoint(A, B, 0.2, 1).y], [100, 0]);
  assert.ok(curvePoint(A, B, 0.2, 0.5).y > 0, "a bend curves the line");
});
