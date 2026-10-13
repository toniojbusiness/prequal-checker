import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company name and "show password" box are left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "company", ask: [/^company( name)?\b/], controls: ["text"], answer: () => leave() },
  { id: "showPassword", ask: [/^show password\b/, /\bshow-password\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Kinco (work and ski gloves), on Salesforce Commerce Cloud. Its log-in page holds the sign-in form
 * and, beside it, the create form: first and last name, a phone (required; it sends no code), the
 * email twice, an optional company, the password twice and an email-list box, unticked if the site
 * ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "kinco-signup",
  name: "Kinco",
  startUrl: "https://www.kinco.com/login/",
  allowedDomains: ["kinco.com"],
  platform: "sfcc",
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#registration-form-password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
