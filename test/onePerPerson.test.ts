// Sites that keep one account per person, not per email (src/main/onePerPerson.ts): a second
// profile of the same person is left out there, not failed, and isn't retried.
import assert from "node:assert/strict";
import { test } from "node:test";
import { personSkip } from "../src/main/onePerPerson";
import type { Platform } from "../src/main/platforms";

const own = (id: string): Platform => ({ id: `own:${id}`, name: id, shared: false });
const xponential: Platform = { id: "xponential", name: "Xponential", shared: true };
const main = [{ name: "Sam", accounts: ["clubpilates-signup", "bloomingdales-signup"] }];

test("a site that says the person has an account already is skipped, naming the profile that has it", () => {
  // As the 2026-10-17 run's reasons read: Bloomingdale's, Windstar's and the Red Cross's.
  for (const said of [
    'The site hasn\'t created the account yet. It says: "Please use a different phone number." Fix anything it highlighted...',
    'The site hasn\'t created the account yet. It says: "This email or phone has been claimed by a different guest."',
    "The site hasn't created the account yet. It answered: \"The information entered matches an existing blood donor account.\"",
  ]) {
    const reason = personSkip({ id: "bloomingdales-signup", platform: own("bloomingdales-signup") }, { state: "needs-user", reason: said }, () => main);
    assert.equal(reason, "This person already has an account here (another profile, Sam), and the site allows one per person, so it is skipped for this profile.", said);
  }
  const alone = personSkip({ id: "redcrossblood-signup", platform: own("redcrossblood-signup") }, { state: "failed", reason: "It matches an existing blood donor account." }, () => []);
  assert.match(alone ?? "", /^This person already has an account here \(another profile\), and/);
});

test("a one-per-person platform's silent refusal is skipped where another profile has an account on it", () => {
  const silent = { state: "needs-user" as const, reason: "The site hasn't created the account yet. Fix anything it highlighted and click \"Sign Up\" in the panel yourself." };
  assert.match(personSkip({ id: "clubpilates-signup", platform: xponential }, silent, () => main) ?? "", /another profile, Sam/);
  // Another of the platform's studios, which the other profile made: the same person's account.
  assert.match(personSkip({ id: "yogasix-signup", platform: xponential }, silent, () => main, ["clubpilates-signup", "yogasix-signup"]) ?? "", /another profile, Sam/);
  assert.equal(personSkip({ id: "yogasix-signup", platform: xponential }, silent, () => [{ name: "Sam", accounts: [] }]), null, "no other profile has it: a refusal like any other");
  assert.equal(personSkip({ id: "golfballs-signup", platform: own("golfballs-signup") }, silent, () => main), null, "a site of its own that says nothing of the person");
});

test("only a run that didn't make the account is skipped, and other profiles are read only then", () => {
  let read = 0;
  const others = () => {
    read++;
    return main;
  };
  for (const state of ["done", "stopped", "skipped", "queued"] as const) {
    assert.equal(personSkip({ id: "clubpilates-signup", platform: xponential }, { state, reason: "Please use a different phone number" }, others), null, state);
  }
  assert.equal(personSkip({ id: "golfballs-signup", platform: own("golfballs-signup") }, { state: "failed", reason: "Timed out" }, others), null);
  assert.equal(read, 0);
});
