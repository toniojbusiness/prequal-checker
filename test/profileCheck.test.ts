// The Profile check: which of a profile's details are missing or unusable for a run's sites, from
// the app's own check of a profile, each site's kind, its unanswered site questions and its own
// past results, without a value of it in what it says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProfile, type CheckedSite } from "../src/main/profileCheck";
import type { ProfileCheck } from "../src/shared/profileCheck";
import type { Profile, SiteQuestionEntry, SiteRecord } from "../src/shared/types";
import { testProfile } from "./profile";

const TODAY = new Date(2026, 11, 18);
const SITES: CheckedSite[] = [
  { id: "bank-a", kind: "prequal" }, { id: "bank-b", kind: "prequal" }, { id: "card-apply", kind: "hardpull" },
  { id: "shop-a-signup", kind: "signup" }, { id: "shop-b-signup", kind: "signup" }, { id: "shop-c-signup", kind: "signup" },
  { id: "pet-quote", kind: "quote" },
];
/** A profile with every required detail and an account password: nothing to fix. */
const complete: Profile = { ...testProfile, accountPassword: "Made-up-pass-1" };

const check = (profile: Partial<Profile>, records: Record<string, SiteRecord> = {}, sites = SITES): ProfileCheck => checkProfile(profile, sites, records, TODAY);
/** What a check found, as "detail problem sites", in its order. */
const found = (result: ProfileCheck): string[] =>
  result.items.map((item) => `${item.target.kind === "field" ? item.target.field : `${item.target.site}: ${item.target.question}`} ${item.problem} ${item.sites}`);
const parked = (reason: string): SiteRecord => ({ state: "parked", done: false, reason, at: "2026-12-01T00:00:00.000Z", need: "question" });
const asked = (over: Partial<SiteQuestionEntry> = {}): SiteQuestionEntry =>
  ({ site: "shop-a-signup", siteName: "Shop A", question: "Select Home Park", control: "choice", options: ["North", "South"], answer: "", at: "2026-12-01T00:00:00.000Z", ...over });

test("a profile with every detail a run needs has nothing to fix", () => {
  assert.deepEqual(check(complete), { items: [], sites: 0 });
});

test("without an SSN or a date of birth, every prequalification and hard pull application would stop", () => {
  const result = check({ ...complete, ssn: "", dateOfBirth: "" });
  assert.deepEqual(found(result), ["ssn empty 3", "dateOfBirth empty 3"]);
  // The same three sites need both: three would stop, not six.
  assert.equal(result.sites, 3);
});

test("without an account password, every sign-up would stop, but one with a password saved for it", () => {
  assert.deepEqual(found(check(testProfile)), ["accountPassword empty 3"]);
  assert.deepEqual(found(check({ ...testProfile, sitePasswords: { "shop-b-signup": "Made-up-pass-2" } })), ["accountPassword empty 2"]);
  // Another of the four saved passwords is typed where the main one isn't saved.
  assert.deepEqual(found(check({ ...testProfile, accountPasswordNoSpecial: "Madeuppass3" })), []);
});

test("a value the app's own check lets through but sites turn down counts the kinds of site that ask for it", () => {
  // Ten digits, but no US number starts 1; a ZIP below the lowest; two letters that are no state.
  assert.deepEqual(found(check({ ...complete, phone: "1234567890" })), ["phone unusable 3"]);
  assert.deepEqual(found(check({ ...complete, zip: "00000" })), ["zip unusable 4"]);
  assert.deepEqual(found(check({ ...complete, state: "ZZ" })), ["state unusable 3"]);
  assert.deepEqual(found(check({ ...complete, state: "PR" })), []);
  assert.deepEqual(found(check({ ...complete, ssn: "000123456" })), ["ssn unusable 3"]);
});

test("a date of birth under 18 is unusable for a credit check, and 18 to the day is not", () => {
  assert.deepEqual(found(check({ ...complete, dateOfBirth: "2008-12-19" })), ["dateOfBirth unusable 3"]);
  assert.deepEqual(found(check({ ...complete, dateOfBirth: "2008-12-18" })), []);
});

test("a detail the app's own check turns down stops every site, as no run starts with it", () => {
  assert.deepEqual(found(check({ ...complete, firstName: "" })), ["firstName empty 7"]);
  assert.deepEqual(found(check({ ...complete, phone: "12345" })), ["phone unusable 7"]);
  // A profile saved before a required detail existed lacks it.
  const { bankAccounts: _, ...older } = complete;
  assert.deepEqual(found(check(older)), ["bankAccounts empty 7"]);
  assert.equal(check(older).sites, 7);
});

test("a site question a run asked and left unanswered counts for its site, in this run only", () => {
  const profile = { ...complete, siteQuestions: [asked()] };
  assert.deepEqual(found(check(profile)), ["shop-a-signup: Select Home Park empty 1"]);
  assert.deepEqual(check(profile).items[0]!.target, { kind: "question", site: "shop-a-signup", siteName: "Shop A", question: "Select Home Park" });
  assert.deepEqual(found(check(profile, {}, SITES.filter((site) => site.id !== "shop-a-signup"))), []);
  assert.deepEqual(found(check({ ...complete, siteQuestions: [asked({ answer: "North" })] })), []);
  // One the site turned the saved answer down for is unanswered again.
  assert.deepEqual(found(check({ ...complete, siteQuestions: [asked({ at: undefined, rejected: "Pick a park" })] })), ["shop-a-signup: Select Home Park empty 1"]);
});

test("a site question only listed ahead of time, which a run may never ask, is not counted", () => {
  assert.deepEqual(found(check({ ...complete, siteQuestions: [asked({ at: undefined, note: "Used only where your profile's gender is not set." })] })), []);
});

test("a site left under Needs you for a question counts for the details the profile still has nothing for", () => {
  const records = {
    "shop-a-signup": parked("It needs Birthday month and Gender filled in. Run it again to get back to this step."),
    "shop-b-signup": parked("\"Next\" is still greyed out, so the site wants something else on this page. Your profile has no answer for: Gender. Run it again to get back to this step."),
    "shop-c-signup": parked("Your profile has no answer for: Username. Run it again to get back to this step."),
  };
  // The date of birth is saved, so "Birthday month" has an answer now.
  assert.deepEqual(found(check(complete, records)), ["gender empty 2", "username empty 1"]);
  assert.equal(check(complete, records).sites, 3);
  assert.deepEqual(found(check({ ...complete, gender: "female", username: "madeupname" }, records)), []);
});

test("a sign-up that stopped for the SSN or date of birth counts for it while it is unset", () => {
  const records = {
    "shop-a-signup": parked("This site needs your SSN and date of birth; add them in your profile, or type them in the panel. Then click Continue in the sidebar."),
    "pet-quote": parked("It needs Date of birth filled in. Run it again to get back to this step."),
  };
  assert.deepEqual(found(check({ ...complete, ssn: "", dateOfBirth: "" }, records, SITES.filter((site) => site.kind === "signup" || site.kind === "quote"))), ["dateOfBirth empty 2", "ssn empty 1"]);
  assert.deepEqual(found(check(complete, records)), []);
});

test("a past result counts only while the site still needs the profile", () => {
  const reason = "It needs Gender filled in. Run it again to get back to this step.";
  assert.deepEqual(found(check(complete, { "shop-a-signup": { ...parked(reason), done: true } })), []);
  assert.deepEqual(found(check(complete, { "shop-a-signup": { ...parked(reason), account: "created" } })), []);
  assert.deepEqual(found(check(complete, { "shop-a-signup": { ...parked("The site is asking for a CAPTCHA. Run it again to get back to this step."), need: "bot-check" } })), []);
});

test("a site whose password rule none of the saved passwords fits counts for the kind of password not saved yet that would", () => {
  const reason = "It needs Password filled in. Shop A takes only passwords of 8 to 12 characters, and none of your saved passwords is one, so choose one for this site. Run it again to get back to this step.";
  const profile = { ...complete, accountPassword: "A-made-up-password-of-many-characters-1" };
  assert.deepEqual(found(check(profile, { "shop-a-signup": parked(reason) })), ["accountPasswordNoSpecial empty 1"]);
  // With that kind saved too, no other kind's shape fits 8 to 12 characters: nothing the editor can fix.
  assert.deepEqual(found(check({ ...profile, accountPasswordNoSpecial: "Madeuppass345" }, { "shop-a-signup": parked(reason) })), []);
});

test("the details most sites need come first, and what it says holds no value of the profile", () => {
  const profile: Profile = { ...testProfile, ssn: "", phone: "1234567890", siteQuestions: [asked()] };
  const result = check(profile, { "shop-b-signup": parked("It needs Gender filled in. Run it again to get back to this step.") });
  // Three sites each, as found; then the one-site ones, the profile's own detail before the site question.
  assert.deepEqual(found(result), ["phone unusable 3", "ssn empty 3", "accountPassword empty 3", "gender empty 1", "shop-a-signup: Select Home Park empty 1"]);
  assert.equal(result.sites, 6);
  const said = JSON.stringify(result);
  for (const value of [profile.firstName, profile.lastName, profile.email, profile.phone, profile.dateOfBirth, profile.addressLine1, profile.zip, profile.city]) {
    assert.ok(!said.includes(value), `the check says a value of the profile: ${value}`);
  }
});

test("a profile with nothing but a name saved is read without a failure", () => {
  const result = check({ firstName: "Zelinda", lastName: "Quarrington" });
  assert.ok(result.items.some((item) => item.target.kind === "field" && item.target.field === "email" && item.problem === "empty"));
  assert.equal(result.sites, SITES.length);
});
