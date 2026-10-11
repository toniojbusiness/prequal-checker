import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: at least 1 letter and 1 number, between 8 and 20 characters. */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,20}$/;

/** "Birthday" takes a month and year ("MM / YYYY"). */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthMonthYear", ask: [/^birthday\b[^|]*\| birthdate\b/], controls: ["text"], answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}${p.dateOfBirth.slice(0, 4)}`) },
];

/**
 * Betty Crocker (General Mills), on its own site. Its register page is one form: email, password,
 * birthday (month and year, see QUESTIONS), ZIP code and a newsletter box (unticked if the site
 * ticks it). "Sign up" creates the account.
 */
export default {
  kind: "signup",
  id: "bettycrocker-signup",
  name: "Betty Crocker",
  startUrl: "https://www.bettycrocker.com/user-profile/register?returnurl=%2f",
  allowedDomains: ["bettycrocker.com"],
  async fill(ctx) {
    const form = "form:has(input#zipcode)";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Betty Crocker takes only passwords of 8 to 20 characters with a letter and a number");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
