// Sites that keep one account per person, not per email (src/main/onePerPerson.ts): a second
// profile of the same person has its account already there, not failed, and isn't retried.
import assert from "node:assert/strict";
import { test } from "node:test";
import { personAccount } from "../src/main/onePerPerson";
import type { Platform } from "../src/main/platforms";

const own = (id: string): Platform => ({ id: `own:${id}`, name: id, shared: false });
const xponential: Platform = { id: "xponential", name: "Xponential", shared: true };
const main = [{ name: "Sam", accounts: ["clubpilates-signup", "bloomingdales-signup"] }];

test("a site that says the person has an account already has it, naming the profile that has it", () => {
  // As the 2026-10-17 run's reasons read: Bloomingdale's, Windstar's and the Red Cross's; and a cinema's.
  for (const said of [
    'The site hasn\'t created the account yet. It says: "Please use a different phone number." Fix anything it highlighted...',
    'The site hasn\'t created the account yet. It says: "This email or phone has been claimed by a different guest."',
    "The site hasn't created the account yet. It answered: \"The information entered matches an existing blood donor account.\"",
    'The site hasn\'t created the account yet. It says: "Cell Phone is already associated to an account." Fix anything it highlighted...',
  ]) {
    const reason = personAccount({ id: "bloomingdales-signup", platform: own("bloomingdales-signup") }, { state: "needs-user", reason: said }, () => main);
    assert.equal(reason, "Account already exists: this person has one here (another profile, Sam), and the site allows one per person.", said);
  }
  const alone = personAccount({ id: "redcrossblood-signup", platform: own("redcrossblood-signup") }, { state: "failed", reason: "It matches an existing blood donor account." }, () => []);
  assert.match(alone ?? "", /^Account already exists: this person has one here \(another profile\), and/);
});

test("a one-per-person platform's silent refusal has the account where another profile has one on it", () => {
  const silent = { state: "needs-user" as const, reason: "The site hasn't created the account yet. Fix anything it highlighted and click \"Sign Up\" in the panel yourself." };
  assert.match(personAccount({ id: "clubpilates-signup", platform: xponential }, silent, () => main) ?? "", /another profile, Sam/);
  // Another of the platform's studios, which the other profile made: the same person's account.
  assert.match(personAccount({ id: "yogasix-signup", platform: xponential }, silent, () => main, ["clubpilates-signup", "yogasix-signup"]) ?? "", /another profile, Sam/);
  assert.equal(personAccount({ id: "yogasix-signup", platform: xponential }, silent, () => [{ name: "Sam", accounts: [] }]), null, "no other profile has it: a refusal like any other");
  assert.equal(personAccount({ id: "acme-signup", platform: own("acme-signup") }, silent, () => main), null, "a site of its own that says nothing of the person");
});

test("only a run that didn't make the account is read so, and other profiles are read only then", () => {
  let read = 0;
  const others = () => {
    read++;
    return main;
  };
  for (const state of ["done", "stopped", "skipped", "queued"] as const) {
    assert.equal(personAccount({ id: "clubpilates-signup", platform: xponential }, { state, reason: "Please use a different phone number" }, others), null, state);
  }
  assert.equal(personAccount({ id: "acme-signup", platform: own("acme-signup") }, { state: "failed", reason: "Timed out" }, others), null);
  assert.equal(read, 0);
});
