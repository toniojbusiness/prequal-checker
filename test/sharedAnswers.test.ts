// Another profile's site question answers, offered to the profile in use (src/main/sharedAnswers.ts):
// only preferences, never personal data, and only what the site took and this profile was shown.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answersFromOthers, PERSONAL_QUESTION } from "../src/main/sharedAnswers";
import type { SiteQuestionEntry } from "../src/shared/types";

const q = (site: string, question: string, answer = "", more: Partial<SiteQuestionEntry> = {}): SiteQuestionEntry => ({ site, siteName: site, question, control: "choice", options: [], answer, ...more });

test("an unanswered site question another profile answered is offered, with that profile's name", () => {
  const mine = [q("nike-signup", "Shopping Preference", "", { options: ["Men's", "Women's"] }), q("princess-signup", "Have you cruised with us before?"), q("sixflags-signup", "Select Home Park", "Magic Mountain")];
  const others = [
    { name: "Sam", siteQuestions: [q("nike-signup", "shopping preference", "Men's"), q("princess-signup", "Have you cruised with us before?", "No"), q("sixflags-signup", "Select Home Park", "Great Adventure")] },
    { name: "Alex", siteQuestions: [q("princess-signup", "Have you cruised with us before?", "Yes")] },
  ];
  assert.deepEqual(answersFromOthers(mine, others), [
    { site: "nike-signup", question: "Shopping Preference", answer: "Men's", from: "Sam" },
    { site: "princess-signup", question: "Have you cruised with us before?", answer: "No", from: "Sam" },
  ], "the same site's question in the same words, the first profile's answer; an answered one left alone");
});

test("never an answer to a question asking for personal data", () => {
  for (const question of ["Date of Birth", "Birthday", "Mobile phone number", "Street address", "ZIP code", "State", "Driver's license number", "Social Security Number", "Passport number", "Member number", "Confirm Email"]) {
    assert.ok(PERSONAL_QUESTION.test(question), question);
    assert.deepEqual(answersFromOthers([q("x-signup", question)], [{ name: "Sam", siteQuestions: [q("x-signup", question, "something")] }]), [], question);
  }
  for (const question of ["Shopping Preference", "Select Home Park", "Have you cruised with us before?", "Preferred store", "How did you hear about us?"]) {
    assert.ok(!PERSONAL_QUESTION.test(question), question);
  }
});

test("not an answer the site turned down, nor one this profile's list doesn't offer, nor another site's", () => {
  const mine = [q("a-signup", "Favorite team", "", { options: ["Red", "Blue"] }), q("b-signup", "Preferred store"), q("c-signup", "Favorite park")];
  const others = [{ name: "Sam", siteQuestions: [q("a-signup", "Favorite team", "Green"), q("b-signup", "Preferred store", "Downtown", { rejected: "Not a store" }), q("d-signup", "Favorite park", "Central")] }];
  assert.deepEqual(answersFromOthers(mine, others), []);
});
