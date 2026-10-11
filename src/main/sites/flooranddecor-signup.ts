import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** "I am a..." Homeowner or PRO, which must be answered: PRO opens business fields (company, address, store). */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "customerType",
    ask: [/\bi am a\.\.\./, /\bdwfrm_accountregistration_customertype\b/],
    controls: ["radio"],
    answer: () => choice(/^homeowner$/i),
  },
];

/**
 * Floor & Decor's register page (/account-register, Salesforce Commerce Cloud) is one form:
 * "I am a..." (see QUESTIONS), first and last name, email, a required phone number, a password
 * twice, and "Get updates on the latest products, trends, and events", which comes ticked and is
 * unticked. "CREATE ACCOUNT" creates the account. The page scores the visit with invisible
 * reCAPTCHA v3, so there is no box to tick. The scan is kept to the register form, away from the
 * footer's newsletter form (its own first name, last name, email and "SIGN UP"). The OneTrust
 * cookie banner is answered with "Reject Non-Essential Cookies".
 */
export default {
  kind: "signup",
  id: "flooranddecor-signup",
  name: "Floor & Decor",
  startUrl: "https://www.flooranddecor.com/account-register",
  allowedDomains: ["flooranddecor.com"],
  platform: "sfcc",
  async fill(ctx) {
    const form = "form[data-js-register-profile-form]";
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { oneTrust: true });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
