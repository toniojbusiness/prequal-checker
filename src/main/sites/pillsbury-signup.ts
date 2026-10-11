import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Birthday" box takes the month and year only, as MM/YYYY. */
const QUESTIONS: SiteQuestion[] = [
  { id: "dateOfBirth", ask: [/^birthday\b/], controls: ["text"], answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}/${p.dateOfBirth.slice(0, 4)}`) },
];

/**
 * Pillsbury's own General Mills site: email, password, birth month and year, ZIP and a newsletter
 * box, unticked; "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "pillsbury-signup",
  name: "Pillsbury",
  startUrl: "https://www.pillsbury.com/user-profile/register?returnurl=%2f",
  allowedDomains: ["pillsbury.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#zipcode', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input#zipcode)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
