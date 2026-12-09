// Missions and Créations (lib/workEvents.ts, docs/experience/MISSIONS-CREATIONS.md §6): the live `work` events carry the
// object's revision; a view reloads only when a newer revision is announced, and a late, older event changes nothing.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { announcedRev, handleWorkEvent, isStale, onWorkEvent, resetWorkEvents } from "../src/lib/workEvents.ts";

test("work events: handled, revisions noted per object, listeners told once per newer revision", () => {
  resetWorkEvents();
  const seen = [];
  const stop = onWorkEvent((ev) => seen.push(`${ev.object}:${ev.id}@${ev.rev}`));
  assert.equal(handleWorkEvent({ type: "rows" }), false, "other events go on to the store");
  assert.equal(handleWorkEvent({ type: "work", object: "mission", id: "mis_1", rev: 1, change: "created" }), true);
  assert.equal(handleWorkEvent({ type: "work", object: "mission", id: "mis_1", rev: 3, change: "progress" }), true);
  assert.equal(handleWorkEvent({ type: "work", object: "mission", id: "mis_1", rev: 2, change: "status" }), true, "a late, older revision is swallowed");
  handleWorkEvent({ type: "work", object: "creation", id: "cre_1", rev: 4, change: "version", versionId: "crv_1" });
  assert.deepEqual(seen, ["mission:mis_1@1", "mission:mis_1@3", "creation:cre_1@4"]);
  assert.equal(announcedRev("mission", "mis_1"), 3);
  assert.equal(announcedRev("mission", "mis_2"), 0);
  assert.equal(isStale("mission", "mis_1", 2), true);
  assert.equal(isStale("mission", "mis_1", 3), false);
  stop();
  handleWorkEvent({ type: "work", object: "mission", id: "mis_1", rev: 9, change: "linked" });
  assert.equal(seen.length, 3, "a stopped listener hears nothing");
  assert.equal(handleWorkEvent({ type: "work", object: "nonsense", id: 1 }), true, "a malformed work event is dropped, never passed on");
});
