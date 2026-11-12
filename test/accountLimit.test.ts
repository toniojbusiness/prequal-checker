// A platform's refusals of new accounts as its sites' code counts them (kit/accountLimit.ts): passed
// on to an app that sets the platform's sites aside, counted here for an older app (1.3.9).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountLimit } from "../src/main/adapters/kit/accountLimit";
import type { AdapterContext } from "../src/main/adapters/types";

const MIN = 60_000;
const T0 = Date.parse("2026-11-12T05:16:00Z");
const TOO_MANY = "Too many attempts, please wait about an hour";

/** A real run's context: an older app's (no platformRefused), or a newer one's, which hears the refusals it is told. */
function ctx(newer: boolean, over: Partial<AdapterContext> = {}): AdapterContext & { told: number } {
  const made = { told: 0 } as AdapterContext & { told: number };
  return Object.assign(made, {
    allowSubmit: true,
    ...(newer ? { platformRefused: () => void made.told++ } : {}),
    ...over,
  });
}

test("an older app's run ends failed at the platform's limit, and its sites aren't tried until it rests", () => {
  let now = T0;
  const koala = new AccountLimit("Koala", { refusals: 2, restMs: 60 * MIN, says: /\btoo many attempts\b/i }, () => now);
  const older = ctx(false);
  koala.before(older);
  assert.throws(() => koala.refused(older, TOO_MANY), /^Error: Koala didn't make the account, because it limits how many new accounts it makes\. Its sites are tried again from about /, "its words close it at once");
  now += 30_000;
  assert.throws(() => koala.before(older), /^Error: This site wasn't tried, because Koala stopped making new accounts at .*\. Its sites are tried again from about /);
  koala.before(ctx(false, { allowSubmit: false }));
  now = T0 + 60 * MIN;
  koala.before(older);
  koala.made();
  // A refusal that doesn't say so may be the brand's own: two in a row are the platform's.
  koala.refused(older, "");
  assert.throws(() => koala.refused(older, "Something went wrong"), /didn't make the account/);
});

test("a store made between two refusals starts the count over", () => {
  const campushub = new AccountLimit("CampusHub", { refusals: 2, restMs: 120 * MIN }, () => T0);
  const older = ctx(false);
  campushub.refused(older, "");
  campushub.made();
  campushub.refused(older, "");
  campushub.before(older);
  assert.throws(() => campushub.refused(older, ""), /^Error: CampusHub didn't make the account/);
  assert.throws(() => campushub.before(older), /from about /);
});

test("a newer app is told of the platform's own refusals and does the rest, so nothing ends here", () => {
  const koala = new AccountLimit("Koala", { refusals: 2, restMs: 60 * MIN, says: /\btoo many attempts\b/i }, () => T0);
  const newer = ctx(true);
  koala.refused(newer, TOO_MANY);
  koala.refused(newer, TOO_MANY);
  koala.refused(newer, "Please enter a valid phone number.");
  assert.equal(newer.told, 2, "told only where the site said it was the limit");
  koala.before(newer);
});
