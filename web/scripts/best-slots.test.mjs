// Social Studio « meilleurs créneaux » (src/components/social/bestSlots.ts): computed from the owner's own measured
// publications only; no suggestion below the minimum; audience counts only when a network gives no action.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestSlots, nextBestTime, scoreOf, MIN_MEASURED } from "../src/components/social/bestSlots.ts";

const NOW = new Date(2026, 11, 18, 11, 0).getTime(); // Friday 18 Dec 2026, 11:00 local
const at = (daysAgo, hour) => { const d = new Date(NOW); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 0, 0, 0); return d.getTime(); };
const post = (when, metrics, status = "published") => ({ scheduledAt: null, deliveries: [{ status, publishedAt: when, metrics }] });

test("score counts actions people took, audience only as a fallback", () => {
  assert.equal(scoreOf({ likes: 10, comments: 2, impressions: 5000 }), 12);
  assert.equal(scoreOf({ views: 300 }), 3);
  assert.equal(scoreOf({}), null);
  assert.equal(scoreOf(null), null);
  assert.equal(scoreOf({ likes: -4, shares: Number.NaN }), null);
});

test("no suggestion below the minimum of measured publications", () => {
  const posts = Array.from({ length: MIN_MEASURED - 1 }, (_, i) => post(at(i + 1, 17), { likes: 50 }));
  const r = bestSlots(posts, NOW);
  assert.equal(r.enough, false);
  assert.deepEqual(r.slots, []);
  assert.equal(r.measured, MIN_MEASURED - 1);
});

test("drafts, failures, unmeasured and old posts are ignored", () => {
  const posts = [
    post(at(1, 9), { likes: 999 }, "failed"), post(at(1, 9), null), post(at(200, 9), { likes: 999 }),
    ...Array.from({ length: MIN_MEASURED }, (_, i) => post(at(7 * (i + 1), 17), { likes: 10 })),
  ];
  const r = bestSlots(posts, NOW);
  assert.equal(r.measured, MIN_MEASURED);
});

test("the hours that did better than average come first", () => {
  const posts = [
    post(at(1, 17), { likes: 80 }), post(at(8, 17), { likes: 60 }), // Thursday 17:00, twice, strong
    post(at(2, 9), { likes: 5 }), post(at(3, 9), { likes: 4 }), post(at(4, 12), { likes: 6 }), post(at(5, 20), { likes: 30 }),
  ];
  const r = bestSlots(posts, NOW);
  assert.equal(r.enough, true);
  assert.equal(r.slots[0].day, 3); // Thursday (Monday = 0)
  assert.equal(r.slots[0].hour, 17);
  assert.equal(r.slots[0].count, 2);
  assert.ok(r.slots.every((s) => s.score > 0));
  assert.ok(!r.slots.some((s) => s.hour === 9), "below-average hours are not suggested");
});

test("next best time is the next such slot, never in the past", () => {
  const slots = [{ day: 3, hour: 17, score: 70, count: 2 }, { day: 4, hour: 10, score: 40, count: 1 }];
  const d = nextBestTime(slots, NOW);
  // Friday 10:00 has passed (it is 11:00): the next is Thursday 24 Dec 17:00.
  assert.equal(d.getDate(), 24);
  assert.equal(d.getHours(), 17);
  assert.equal(nextBestTime([], NOW), null);
});

test("cross-posts count as distinct posts, not channels", () => {
  const multiple = post(at(1,17), {likes:100}); const copy=multiple.deliveries[0];
  multiple.deliveries.push({...copy}, {...copy}, {...copy});
  const two=[multiple,post(at(2,17),{likes:1})];
  assert.deepEqual(bestSlots(two,NOW),{slots:[],measured:2,enough:false});
  const five=[...two,post(at(3,17),{likes:2}),post(at(4,17),{likes:3}),post(at(5,17),{likes:4})];
  const r=bestSlots(five,NOW);
  assert.equal(r.measured,5);
  assert.equal(r.slots[0].count,1);
  assert.deepEqual(r,bestSlots([post(at(1,17),{likes:100}),...five.slice(1)],NOW));
  multiple.deliveries.push({...copy,publishedAt:at(1,18)});
  assert.equal(bestSlots(five,NOW).measured,5);
});
