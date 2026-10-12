import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The optional phone is left empty: the form doesn't need it. */
const QUESTIONS: SiteQuestion[] = [
  { id: "phone", ask: [/\bphone number\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Paul Smith's own US site: its create-account page, drawn by script, asks first and last name,
 * email, an optional birthday, an optional phone (left empty) and a new password twice; "CREATE
 * ACCOUNT" makes the account. The footer's newsletter and Collectors Club boxes have forms and
 * "Submit" buttons of their own, never clicked.
 */
export default {
  kind: "signup",
  id: "paulsmith-signup",
  name: "Paul Smith",
  startUrl: "https://www.paulsmith.com/customer/register",
  allowedDomains: ["paulsmith.com"],
  async fill(ctx) {
    const form = 'form:has(input[autocomplete="new-password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
