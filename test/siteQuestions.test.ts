// Site questions: what a run records when the profile can't answer, how entries are kept one per
// question, how a later wording finds its entry, and how saved answers fill and are turned down.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SiteQuestionEntry } from "../src/shared/types";
import { addAsked, answerOf, applySiteAnswers, cleanSiteQuestions, findSiteQuestion, sameQuestion } from "../src/main/adapters/siteAnswers";
import { validateProfile } from "../src/main/profile";
import { SITE_QUESTIONS_LISTED } from "../src/main/siteQuestionsListed";
import { testProfile } from "./profile";

const park = { question: "Select Home Park", control: "choice", options: ["Six Flags Magic Mountain", "Cedar Point", "Knott's Berry Farm"] } as const;

const entry = (over: Partial<SiteQuestionEntry> = {}): SiteQuestionEntry => ({
  site: "six-flags-signup", siteName: "Six Flags", question: "Select Home Park", control: "choice", options: [...park.options], answer: "", ...over,
});

test("a question the profile can't answer is recorded with its site, wording, control and options", () => {
  const list = addAsked([], "six-flags-signup", "Six Flags", [{ ...park, options: [...park.options] }], "2026-10-09T00:00:00.000Z");
  assert.deepEqual(list, [entry({ at: "2026-10-09T00:00:00.000Z" })]);
});

test("a question asked again is one entry: its answer stays, its wording and options become the latest", () => {
  let list = addAsked([], "six-flags-signup", "Six Flags", [{ ...park, options: [] }]);
  list = applySiteAnswers(list, [{ site: "six-flags-signup", question: "Select Home Park", answer: "Cedar Point" }]);
  list = addAsked(list, "six-flags-signup", "Six Flags", [{ question: "Select your home park", control: "choice", options: [...park.options] }, { question: "Home park", control: "choice", options: [] }]);
  assert.equal(list.length, 1);
  assert.equal(list[0]!.question, "Home park");
  assert.equal(list[0]!.answer, "Cedar Point");
  assert.deepEqual(list[0]!.options, park.options);
  // Another site's, or the same wording as a typed answer, is another question.
  list = addAsked(list, "kroger-signup", "Kroger", [{ question: "Home park", control: "choice", options: [] }]);
  list = addAsked(list, "six-flags-signup", "Six Flags", [{ question: "Home park", control: "text", options: [] }]);
  assert.equal(list.length, 3);
});

test("profiles read from disk keep one well-formed entry per site and wording", () => {
  const clean = cleanSiteQuestions([entry(), entry({ question: "select home park*" }), { site: "", question: "x" }, null, entry({ site: "other", control: "bogus" as never })]);
  assert.equal(clean.length, 2);
  assert.equal(clean[1]!.control, "text");
  assert.deepEqual(cleanSiteQuestions("nope"), []);
});

test("wording matches tolerate small changes, not a different question", () => {
  assert.ok(sameQuestion("Select Home Park*", "home park"));
  assert.ok(sameQuestion("Select your home park", "Home Park (required)"));
  assert.ok(sameQuestion("Membership type", "Type of membership"));
  assert.ok(sameQuestion("What is your home airport?", "Home airport"));
  assert.ok(sameQuestion("Preferred stores", "Preferred store"));
  assert.ok(!sameQuestion("Home park", "Preferred park"));
  assert.ok(!sameQuestion("Security question", "Security answer"));
  assert.ok(!sameQuestion("Promo code", "Verification code"));
  assert.ok(!sameQuestion("Gender", "Gender identity"));
});

test("an entry is found by its kind of answer and wording, the exact wording first", () => {
  const entries = [entry({ question: "Home park region" }), entry({ question: "Home park" }), entry({ question: "Home park", control: "text" })];
  assert.equal(findSiteQuestion(entries, "Home Park*", "choice"), entries[1]);
  assert.equal(findSiteQuestion(entries, "Select your home park", "text"), entries[2]);
  assert.equal(findSiteQuestion(entries, "Favorite ride", "choice"), undefined);
});

test("a saved answer types its text, or picks the option of the same text however cased or spaced", () => {
  assert.equal(answerOf(entry()), null);
  assert.deepEqual(answerOf(entry({ control: "text", answer: "Gold" })), { kind: "text", text: "Gold", pick: undefined });
  const answer = answerOf(entry({ answer: "Knott's Berry Farm" }));
  assert.equal(answer?.kind, "choice");
  const picks = park.options.filter((o) => answer?.kind === "choice" && answer.option.test(o));
  assert.deepEqual(picks, ["Knott's Berry Farm"]);
  assert.ok(answer?.kind === "choice" && answer.option.test("  KNOTT'S  berry farm "));
  // Never a near option: another park with a shared word is a different answer.
  assert.ok(answer?.kind === "choice" && !answer.option.test("Knott's Soak City"));
});

test("an answer the site turns down makes the question unanswered again, with what the site said", () => {
  let list = [entry({ answer: "Cedar Point" })];
  list = addAsked(list, "six-flags-signup", "Six Flags", [{ ...park, options: ["Six Flags Magic Mountain"], rejected: 'none of its options is "Cedar Point"' }]);
  assert.equal(list[0]!.answer, "");
  assert.equal(list[0]!.rejected, 'none of its options is "Cedar Point"');
  // Answering it again clears that.
  list = applySiteAnswers(list, [{ site: "six-flags-signup", question: "Select Home Park", answer: " Six Flags Magic Mountain " }]);
  assert.equal(list[0]!.answer, "Six Flags Magic Mountain");
  assert.equal(list[0]!.rejected, undefined);
});

test("the editor answers and removes entries by site and wording, leaving others as stored", () => {
  const added = entry({ site: "kroger-signup", question: "Preferred store", control: "text", options: [] });
  const list = applySiteAnswers([entry(), added], [{ site: "six-flags-signup", question: "select home park", answer: "", remove: true }, { site: "nowhere", question: "x", answer: "y" }]);
  assert.deepEqual(list, [added]);
});

test("questions known ahead of time are listed once per version, and one removed stays removed", () => {
  const listed = validateProfile(testProfile);
  assert.equal(listed.siteQuestionsListed, SITE_QUESTIONS_LISTED.version);
  assert.deepEqual(listed.siteQuestions.map((q) => q.site), SITE_QUESTIONS_LISTED.questions.map((q) => q.site));
  assert.ok(listed.siteQuestions.every((q) => q.answer === "" && !q.at));
  const removed = applySiteAnswers(listed.siteQuestions, [{ site: "asics-signup", question: "Gender", answer: "", remove: true }]);
  const again = validateProfile({ ...listed, siteQuestions: removed });
  assert.ok(!again.siteQuestions.some((q) => q.site === "asics-signup"));
  // A question a run already recorded isn't listed twice.
  const recorded = validateProfile({ ...testProfile, siteQuestions: [entry({ site: "asics-signup", siteName: "ASICS", question: "Gender*", options: ["Men", "Women"], answer: "Men" })] });
  assert.equal(recorded.siteQuestions.filter((q) => q.site === "asics-signup").length, 1);
  assert.equal(recorded.siteQuestions[0]!.answer, "Men");
});

test("a profile saved before the name suffix and income periods loads with no suffix and yearly incomes", () => {
  const { nameSuffix: _, incomePeriod: __, netIncomePeriod: ___, ...old } = testProfile;
  const loaded = validateProfile(old);
  assert.equal(loaded.nameSuffix, "");
  assert.equal(loaded.incomePeriod, "annual");
  assert.equal(loaded.netIncomePeriod, "annual");
  assert.equal(validateProfile({ ...testProfile, nameSuffix: "iii", incomePeriod: "monthly" }).nameSuffix, "iii");
  assert.throws(() => validateProfile({ ...testProfile, nameSuffix: "esq" as never }), /suffix is invalid/);
  assert.throws(() => validateProfile({ ...testProfile, incomePeriod: "weekly" as never }), /income period is invalid/);
});
