import assert from "node:assert/strict";
import { test } from "node:test";
import { entitlementsIn, entitlementsOf, isPlan, METERED_PLAN, PLAN_DEFAULTS, PLANS, TESTER_PLAN, TRIAL_PLAN } from "../src/lib/plans.ts";

test("the plans are Pro (2 computers, 2 people) and Run (1 computer, any number of people, billed by the run), each with 2 swaps in 30 days; the trial and testers are Pro's", () => {
  assert.deepEqual(PLANS, ["pro", "run"]);
  assert.deepEqual(PLAN_DEFAULTS, {
    pro: { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2, trialHours: 24 },
    run: { maxDevices: 1, maxProfiles: null, swapsPer30Days: 2, trialHours: 24 },
  });
  assert.deepEqual([TRIAL_PLAN, TESTER_PLAN, METERED_PLAN], ["pro", "pro", "run"]);
  assert.ok(isPlan("pro") && isPlan("run"));
  assert.ok(!isPlan("Pro") && !isPlan("starter") && !isPlan("enterprise") && !isPlan(undefined));
});

test("an item's entitlements are the whole numbers of 0 or more it holds; anything else is left to the layer under it", () => {
  assert.deepEqual(entitlementsIn({ maxDevices: 3, maxProfiles: 0, swapsPer30Days: -1, trialHours: 1.5, grantedBy: "support", features: ["x"] }), { maxDevices: 3, maxProfiles: 0 });
  assert.deepEqual(entitlementsIn({ maxDevices: "3", maxProfiles: Number.NaN, swapsPer30Days: Number.POSITIVE_INFINITY, trialHours: null }), {});
  assert.deepEqual(entitlementsIn(null), {});
  assert.deepEqual(entitlementsOf("run", { maxDevices: 2, trialHours: "long" }, { maxDevices: 4, reason: "a second laptop" }), { maxDevices: 4, maxProfiles: null, swapsPer30Days: 2, trialHours: 24 });
  assert.equal(entitlementsOf("run", { maxProfiles: null }, { maxProfiles: 3 }).maxProfiles, 3, "an override can still set one");
  assert.deepEqual(entitlementsOf("pro", null, null), PLAN_DEFAULTS.pro);
});
