import assert from "node:assert/strict";
import { test } from "node:test";
import { entitlementsIn, entitlementsOf, isPlan, PLAN_DEFAULTS, PLANS, TRIAL_PLAN } from "../src/lib/plans.ts";

test("the plans are Starter (1 computer, 1 person) and Pro (2 and 2), each with 2 swaps in 30 days and a 24-hour trial", () => {
  assert.deepEqual(PLANS, ["starter", "pro"]);
  assert.deepEqual(PLAN_DEFAULTS, {
    starter: { maxDevices: 1, maxProfiles: 1, swapsPer30Days: 2, trialHours: 24 },
    pro: { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2, trialHours: 24 },
  });
  assert.equal(TRIAL_PLAN, "pro");
  assert.ok(isPlan("pro") && isPlan("starter"));
  assert.ok(!isPlan("Pro") && !isPlan("enterprise") && !isPlan(undefined));
});

test("an item's entitlements are the whole numbers of 0 or more it holds; anything else is left to the layer under it", () => {
  assert.deepEqual(entitlementsIn({ maxDevices: 3, maxProfiles: 0, swapsPer30Days: -1, trialHours: 1.5, grantedBy: "support", features: ["x"] }), { maxDevices: 3, maxProfiles: 0 });
  assert.deepEqual(entitlementsIn({ maxDevices: "3", maxProfiles: Number.NaN, swapsPer30Days: Number.POSITIVE_INFINITY, trialHours: null }), {});
  assert.deepEqual(entitlementsIn(null), {});
  assert.deepEqual(entitlementsOf("starter", { maxDevices: 2, trialHours: "long" }, { maxDevices: 4, reason: "a second laptop" }), { maxDevices: 4, maxProfiles: 1, swapsPer30Days: 2, trialHours: 24 });
  assert.deepEqual(entitlementsOf("pro", null, null), PLAN_DEFAULTS.pro);
});
