// Needs you's groups, from the wording of hand-offs and parked runs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedReason } from "../src/main/adapters/guards";
import { needOf, needsYou, type Need } from "../src/shared/types";

/** [a hand-off as a site, the step filler or a YOLO summary words it, its group] */
const REASONS: Array<[string, Need]> = [
  ["This site needs your date of birth; add it in your profile, or type it in the panel. Then click Continue in the sidebar.", "question"],
  ["This site needs your SSN; add it in your profile, then run it again.", "question"],
  ["The site is asking for a CAPTCHA. Complete it in the panel, then click Continue in the sidebar.", "bot-check"],
  ["The site is asking you to tick the \"I'm not a robot\" box. Tick it in the panel, then click Continue in the sidebar.", "bot-check"],
  ["The site's check of the browser hasn't finished. Wait for the site in the panel, doing anything it asks, then click Continue in the sidebar.", "bot-check"],
  ["The site is asking for Cloudflare's check that you are human. Complete it in the panel, then click Continue in the sidebar.", "bot-check"],
  ["The site is asking for a bot check. Complete it in the panel, then click Continue in the sidebar.", "bot-check"],
  ["Gap's bot protection turned down the email lookup, and the page went back to its email box. Enter your email and click Continue in the panel, then click Continue in the sidebar.", "bot-check"],
  ['Please tick the CAPTCHA, then click Continue in the sidebar, and I\'ll click "Create account".', "bot-check"],
  ["The site is asking for a verification code. Complete it in the panel, then click Continue in the sidebar.", "code"],
  ["Levi's emailed you a verification code. Enter it in the panel and click its Continue, then click Continue here.", "code"],
  ["The site didn't take the code from your email. The site is asking for a verification code. Complete it in the panel, then click Continue in the sidebar.", "code"],
  ["Sign-up sent, but this site emails a code to finish the account and Gmail isn't connected to read it, so it may not be finished. Check your email, and sign in on the site to finish it.", "code"],
  ["Sign-up sent, but it may not be finished. No email from the site reached Gmail. Open the link in that email yourself to finish the account.", "code"],
  ["It needs Birthday month and Gender filled in. Then click Continue in the sidebar.", "question"],
  ["Please choose your Title (Dr., Miss, Mr., Mrs., Ms. or Mstr.) at the top of the form, then click Continue.", "question"],
  ['"Next" is still greyed out, so the site wants something else on this page. Your profile has no answer for: Gender Fill it in the panel, then click Continue in the sidebar.', "question"],
  ["Enter the loan amount you want in the panel, then click Continue in the sidebar.", "question"],
  ["Filled up to its final step, which you submit yourself. Run it again to review it in the panel.", "review"],
  ["Stopped on a page with no questions I recognise. Run it again to look at it in the panel.", "review"],
  ["The site didn't move on. Fix anything it highlighted, then click Continue in the sidebar.", "review"],
  ["A pop-up is covering the form. Close it in the panel, then click Continue in the sidebar.", "review"],
  ["The site wants you to sign in or create an account. Do that in the panel, then click Continue in the sidebar.", "review"],
  ["Filled up to its final step. Review it in the panel and submit it yourself if it looks right; to go on to the next site, click Continue.", "review"],
];

for (const [reason, need] of REASONS) {
  test(`${need}: ${reason}`, () => {
    assert.equal(needOf(reason), need);
    // Parking a hand-off keeps its group.
    assert.equal(needOf(parkedReason(reason)), need);
  });
}

test("a pass's final step, parked by Skip, says to run it again", () => {
  assert.equal(
    parkedReason("Filled up to its final step. Review it in the panel and submit it yourself if it looks right; to go on to the next site, click Continue."),
    "Filled up to its final step. Review it in the panel and submit it yourself if it looks right. Run it again to get back to this step.",
  );
});

test("a record needs you while it has a need and nothing is done", () => {
  const at = "2026-10-09T00:00:00.000Z";
  assert.equal(needsYou({ state: "parked", done: false, reason: "It needs Gender filled in.", at, need: "question" }), "question");
  // Saved before Needs you had groups.
  assert.equal(needsYou({ state: "parked", done: false, reason: "The site is asking for a CAPTCHA. Run it again to get back to this step.", at }), "bot-check");
  assert.equal(needsYou({ state: "stopped", done: false, reason: "Stopped", at }), undefined);
  assert.equal(needsYou({ state: "parked", done: false, reason: "It needs Gender filled in.", at, need: "question", account: "existing" }), undefined);
  assert.equal(needsYou({ state: "ready-to-submit", done: true, reason: "Filled", at, need: "review" }), undefined);
  assert.equal(needsYou(undefined), undefined);
});
