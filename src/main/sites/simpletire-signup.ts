import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its name boxes carry no labels of their own (one reads only as "This field is required."), so
 * they are known by their names.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "firstName", ask: [/registration_form\[firstname\]/], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "lastName", ask: [/registration_form\[lastname\]/], controls: ["text"], answer: (p) => text(p.lastName) },
];

/**
 * SimpleTire's own sign-in site: first and last name, email, an optional mobile and password twice;
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "simpletire-signup",
  name: "SimpleTire",
  startUrl: "https://signon.simpletire.com/register",
  allowedDomains: ["simpletire.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#registerForm input#inputConfirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form: 'form#registerForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
