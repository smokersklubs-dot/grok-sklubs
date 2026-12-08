// « Tableau de bord tenu par les bots » (lib/sparkline.ts, components/BotCards.tsx): the small chart of a card stays in
// its box, reads left to right, flat data sits in the middle, bars start from zero.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { sparkBars, sparkPath } from "../src/lib/sparkline.ts";

const coords = (d) => [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

test("sparkPath: inside the box, left to right, highest value on top", () => {
  const pts = coords(sparkPath([3, 9, 1, 5], 120, 32));
  assert.equal(pts.length, 4);
  for (const [x, y] of pts) { assert.ok(x >= 2 && x <= 118); assert.ok(y >= 2 && y <= 30); }
  assert.deepEqual(pts.map(([x]) => x), [...pts.map(([x]) => x)].sort((a, b) => a - b));
  assert.equal(pts[1][1], 2, "the highest value touches the top margin");
  assert.equal(pts[2][1], 30, "the lowest the bottom margin");
});

test("sparkPath: flat data in the middle; fewer than 2 points draws nothing", () => {
  assert.ok(coords(sparkPath([4, 4, 4], 120, 32)).every(([, y]) => y === 16));
  assert.equal(sparkPath([1], 120, 32), "");
});

test("sparkBars: from zero, at least 1 px, the biggest fills the box", () => {
  assert.deepEqual(sparkBars([0, 5, 10], 32), [1, 14, 28]);
  assert.ok(sparkBars([-2, 2], 32).every((h) => h >= 1));
});
