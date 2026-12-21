import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedPlan, signupOffer } from "../src/lib/signupPlan.ts";
import { isFreeOffer, planComputer } from "../../server/src/clientshared/publicPlans.ts";

test("a pricing link carries the offer immediately without pre-accepting the terms", () => {
  for (const url of ["?plan=pro-42", "?auth=signup&plan=pro-42"]) {
    assert.deepEqual(signupOffer(url), { plan: "pro-42", planInvite: undefined, acceptTerms: false });
  }
  assert.equal(signupOffer("?auth=signup").plan, undefined);
  assert.equal(signupOffer("?plan=" + "a".repeat(41)).plan, undefined);
  assert.deepEqual(signupOffer("?plan=byok&plan_invite=abc"), { plan: undefined, planInvite: "abc", acceptTerms: false });
});

test("pricing distinguishes no computer, temporary access and one personal computer", () => {
  const free = { kind: "free", maxAwakeComputers: 1 };
  assert.equal(planComputer(free, "none"), "none");
  assert.equal(planComputer(free, "pool"), "pool");
  assert.equal(planComputer(free, "personal"), 1);
  assert.equal(planComputer({ ...free, kind: "included" }, "none"), 1);
  assert.equal(planComputer({ ...free, maxAwakeComputers: 0 }, "pool"), "none");
  assert.equal(planComputer({ kind: "byok", maxAwakeComputers: 0 }, "personal"), "none");
});

test("the free CTA targets an actual free tier, even when the first/default tier is paid", () => {
  const plans = [{ kind: "byok", priceEur: 0, id: "keys" }, { kind: "free", priceEur: 0, id: "starter" }];
  assert.equal(plans.find(isFreeOffer)?.id, "starter");
  assert.equal(isFreeOffer({ kind: "free", priceEur: 7 }), false);
  assert.equal(isFreeOffer({ kind: "included", priceEur: 0 }), false);
});

test("a link to a plan that cannot be paid yet: the plan is named, and no account starts on it", () => {
  const plans = [{ id: "free", kind: "free", priceEur: 0 }, { id: "included", kind: "included", priceEur: 39 }];
  assert.deepEqual(linkedPlan(plans, "included", false), { plan: plans[1], closed: true });
  assert.deepEqual(linkedPlan(plans, "included", true), { plan: plans[1], closed: false });
  assert.deepEqual(linkedPlan(plans, "free", false), { plan: plans[0], closed: false });
  assert.equal(linkedPlan(plans, "gone", true), null);
});
