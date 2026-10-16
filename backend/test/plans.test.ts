import assert from "node:assert/strict";
import { test } from "node:test";
import { entitlementsIn, entitlementsOf, isPlan, PLAN_DEFAULTS, PLANS, RUN_PLAN, TESTER_ENTITLEMENTS, TESTER_PLAN, TRIAL_FINISH_MINUTES, TRIAL_PLAN, TRIAL_SIGNUPS } from "../src/lib/plans.ts";

test("the plans are Pro (2 computers) and Run (1 computer, charged by the run), each with 2 swaps in 30 days and any number of people, and Business with no limit; the trial is Pro's, testers Pro with 2 people", () => {
  assert.deepEqual(PLANS, ["pro", "run", "business"]);
  assert.deepEqual(PLAN_DEFAULTS, {
    pro: { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 },
    run: { maxDevices: 1, maxProfiles: null, swapsPer30Days: 2 },
    business: { maxDevices: null, maxProfiles: null, swapsPer30Days: null },
  });
  assert.deepEqual([TRIAL_PLAN, TESTER_PLAN, RUN_PLAN], ["pro", "pro", "run"]);
  assert.deepEqual(TESTER_ENTITLEMENTS, { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2 }, "testers: the one limit on people left");
  assert.deepEqual([TRIAL_SIGNUPS, TRIAL_FINISH_MINUTES], [30, 60], "the trial: 30 sign-ups, the last given an hour to finish");
  assert.ok(isPlan("pro") && isPlan("run"));
  assert.ok(!isPlan("Pro") && !isPlan("starter") && !isPlan("enterprise") && !isPlan(undefined));
});

test("an item's entitlements are the whole numbers of 0 or more it holds; anything else is left to the layer under it", () => {
  assert.deepEqual(entitlementsIn({ maxDevices: 3, maxProfiles: 0, swapsPer30Days: -1, trialHours: 48, grantedBy: "support", features: ["x"] }), { maxDevices: 3, maxProfiles: 0 }, "a trialHours left from the 24-hour trial is no entitlement");
  assert.deepEqual(entitlementsIn({ maxDevices: "3", maxProfiles: Number.NaN, swapsPer30Days: Number.POSITIVE_INFINITY }), {});
  assert.deepEqual(entitlementsIn(null), {});
  assert.deepEqual(entitlementsIn({ maxDevices: null, maxProfiles: undefined }), { maxDevices: null }, "null is no limit; missing, the layer under it");
  assert.equal(entitlementsOf("pro", { maxProfiles: 2 }, null).maxProfiles, 2, "a PLAN# item seeded before still counts, until set to none");
  assert.equal(entitlementsOf("pro", { maxDevices: null }, null).maxDevices, null, "a plan's limit set to none");
  assert.deepEqual(entitlementsOf("run", { maxDevices: 2 }, { maxDevices: 4, reason: "a second laptop" }), { maxDevices: 4, maxProfiles: null, swapsPer30Days: 2 });
  assert.equal(entitlementsOf("run", { maxProfiles: null }, { maxProfiles: 3 }).maxProfiles, 3, "an override can still set one");
  assert.deepEqual(entitlementsOf("pro", null, null), PLAN_DEFAULTS.pro);
});
