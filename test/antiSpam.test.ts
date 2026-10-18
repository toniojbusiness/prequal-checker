// CleanTalk, the anti-spam service of many WordPress stores (src/main/adapters/antiSpam.ts): a
// profile whose address it lists as a spam sender is skipped on its sites, said plainly.
import assert from "node:assert/strict";
import { test } from "node:test";
import { antiSpamSkip, cleantalkListedBy, cleantalkSkip, isCleantalkSkip } from "../src/main/adapters/antiSpam";
import type { SiteRecord } from "../src/shared/types";

const at = (minutes: number) => new Date(Date.UTC(2026, 9, 17, 3, minutes)).toISOString();

test("a site that says \"Sender blacklisted\" is skipped for the profile, naming itself", () => {
  const said = 'The site hasn\'t created the account yet. It says: "*** Sender blacklisted. Anti-Spam by CleanTalk ***" Run it again to get back to this step.';
  assert.equal(antiSpamSkip(said, "Chaffree"), cleantalkSkip("Chaffree"));
  assert.equal(cleantalkSkip("Chaffree"), "CleanTalk, the anti-spam service this site uses, lists this profile's email address as a spam sender (Chaffree said \"Sender blacklisted\"), so its CleanTalk sites are skipped for this profile.");
  assert.ok(isCleantalkSkip(cleantalkSkip("Chaffree")));
});

test("a later CleanTalk site's run, stopped as the address is listed, is skipped naming the first site", () => {
  const parked = `${cleantalkSkip("Chaffree")} Run it again to get back to this step.`;
  assert.equal(antiSpamSkip(parked, "Leatherby's"), cleantalkSkip("Chaffree"));
});

test("other refusals, CleanTalk's \"submitted too quickly\" among them, aren't skips", () => {
  assert.equal(antiSpamSkip("*** You submitted too quickly. Anti-Spam by CleanTalk ***", "Kew Labs"), null);
  assert.equal(antiSpamSkip("Your IP has been flagged as spam", "Gahmusa"), null);
  assert.equal(antiSpamSkip("The site hasn't created the account yet.", "Golfballs"), null);
});

test("the profile's ledger says which site's CleanTalk listed it first, or none", () => {
  const records: Record<string, SiteRecord> = {
    "a-signup": { state: "submitted", done: true, reason: "Sign-up sent.", at: at(1), account: "created" },
    "leatherbys-signup": { state: "parked", done: false, reason: "x", at: at(9), skipped: cleantalkSkip("Chaffree") },
    "chaffree-signup": { state: "parked", done: false, reason: "x", at: at(5), skipped: cleantalkSkip("Chaffree") },
    "b-signup": { state: "parked", done: false, reason: "x", at: at(2), skipped: "same driver's license as the main profile" },
  };
  assert.equal(cleantalkListedBy(records, (id) => id), "Chaffree");
  assert.equal(cleantalkListedBy({ "a-signup": records["a-signup"]!, "b-signup": records["b-signup"]! }, (id) => id), null);
});
