import test from "node:test";
import assert from "node:assert/strict";
import { approvalBlocker } from "../src/components/social/approvalPreflight.ts";

const warning = { code: "noAlt", blocking: false };
const blocker = { code: "needsReauth", blocking: true };
const post = (...deliveries) => ({ deliveries });
test("current blocking issue disables approval for the selected pending group", () => {
  assert.equal(approvalBlocker(post({ status: "awaiting_approval", issues: [warning] }, { status: "awaiting_approval", issues: [blocker] })), blocker);
});
test("nonblocking warnings and unrelated deliveries do not prevent approval", () => {
  assert.equal(approvalBlocker(post({ status: "published", issues: [blocker] }, { status: "failed", issues: [blocker] }, { status: "awaiting_approval", issues: [warning] })), undefined);
});
test("after a connection is restored the exact same pending group can be approved", () => {
  const d = { status: "awaiting_approval", issues: [blocker] };
  assert.equal(approvalBlocker(post(d)), blocker);
  d.issues = [];
  assert.equal(approvalBlocker(post(d)), undefined);
});
