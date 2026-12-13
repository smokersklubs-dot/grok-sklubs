// L146 « filtre d'activité dans la liste des bots » (lib/botactivity.ts): waiting for you wins over working, counts per
// state, an unknown saved filter falls back to « Tous ».
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { activityCounts, activityOf, matches, parseFilter } from "../src/lib/botactivity.ts";

const bots = [{ id: "a", unread: 0 }, { id: "b", unread: 2 }, { id: "c", unread: 0 }, { id: "d", unread: 0 }];
const live = { a: { running: true, awaiting: null }, c: { running: true, awaiting: { reason: "x" } } };

test("activity: waiting for you (a question, an approval, an unread reply) before working, else resting", () => {
  assert.equal(activityOf(bots[0], live.a), "working");
  assert.equal(activityOf(bots[1], undefined), "waiting");
  assert.equal(activityOf(bots[2], live.c), "waiting");
  assert.equal(activityOf(bots[3], undefined), "idle");
  assert.deepEqual(activityCounts(bots, live), { all: 4, unread: 1, waiting: 2, working: 2, idle: 1 });
  // « Non lus » (OBT-086): only the bots with a reply not read yet, also counted under « T'attendent ».
  assert.deepEqual(bots.filter((b) => matches(b, live[b.id], "unread")).map((b) => b.id), ["b"]);
  assert.equal(parseFilter("unread"), "unread");
  assert.deepEqual(bots.filter((b) => matches(b, live[b.id], "waiting")).map((b) => b.id), ["b", "c"]);
  assert.equal(bots.filter((b) => matches(b, live[b.id], "all")).length, 4);
});

test("saved filter: a known value is kept, anything else is « all »", () => {
  assert.equal(parseFilter("working"), "working");
  assert.equal(parseFilter("busy"), "all");
  assert.equal(parseFilter(null), "all");
});


test("a hidden active lane and unread replies do not hide working agents",()=>{
 const bot={id:"e",unread:2};const live={running:false,awaiting:{reason:"approval"},tasks:[{running:false,awaiting:{reason:"approval"}},{running:true,awaiting:null}]};
 assert.equal(matches(bot,live,"working"),true);assert.equal(matches(bot,live,"waiting"),true);assert.equal(matches(bot,live,"idle"),false);
 assert.deepEqual(activityCounts([bot],{e:live}),{all:1,unread:1,waiting:1,working:1,idle:0});
});
