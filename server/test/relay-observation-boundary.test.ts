import { test } from "node:test";
import assert from "node:assert/strict";
import { admitDirectPicture, freshLiveFrame, markLiveFrame, pointerLock, requireDirectPicture, validLivePacket } from "../src/relay-live-observation.js";

const packet = { viewId: "view1", seq: 7, width: 1280, height: 800, format: "jpeg", data: "/9j/AAAA" };

test("only progressing live sequences may refresh an observed screen", () => {
  assert.ok(validLivePacket(packet, 6));
  for (const seq of [0, -4, 2, 6, 6.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validLivePacket({ ...packet, seq }, 6), false);
  }
  assert.equal(validLivePacket(packet, 7), false);
});

test("view frames must match the negotiated format, geometry and size", () => {
  for (const patch of [{ format: "png" }, { data: "" }, { data: "notajpeg" }, { data: "/9j/AB?" }, { data: "/9j/" + "A".repeat(4 * 1024 * 1024) }, { width: 1281 }, { height: NaN }, { height: -1 }, { width: 1.5 }, { viewId: "v".repeat(65) }]) {
    assert.equal(validLivePacket({ ...packet, ...patch }, 0), false);
  }
});

test("an observation pinned before a viewer or control change cannot consume a new picture", () => {
  const token = { session: {}, view: {} };
  const frame = { ...packet, at: 1000 };
  markLiveFrame(frame, token);
  assert.equal(freshLiveFrame(frame, token, 1999, { ...token }), frame);
  assert.equal(freshLiveFrame(frame, token, 2000, token), null);
  assert.equal(freshLiveFrame(frame, token, Infinity, token), null);
  assert.equal(freshLiveFrame(frame, token, 1010, { ...token, view: {} }), null);
  assert.equal(freshLiveFrame(frame, token, 1010, { ...token, session: {} }), null);
  assert.equal(freshLiveFrame(frame, null, 1010, token), null);
});

test("an earlier screenshot cannot unlock coordinates after a newer read-only view", () => {
  const session = {}, unrelated = {};
  const before = pointerLock(session);
  requireDirectPicture(session);
  const first = pointerLock(session);
  assert.equal(admitDirectPicture(session, before), false);
  assert.ok(first);
  assert.equal(pointerLock(unrelated), undefined);
  requireDirectPicture(session);
  assert.equal(admitDirectPicture(session, first), false, "the newer read wins");
  assert.ok(pointerLock(session));
  assert.equal(admitDirectPicture(session, pointerLock(session)), true);
  assert.equal(pointerLock(session), undefined);
});
