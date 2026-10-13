import { leave, uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "Sign up for a FREE Good Sam Basic Membership" box, which the site ticks, would enroll the
 * account in Good Sam too: unticked. Its Good Sam member number box is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "goodSam", ask: [/\bgood sam\b/, /\bloyaltysignup\b/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "goodSamNumber", ask: [/\battachmembership\b/, /\bmembership (number|#)/], controls: ["text"], answer: () => leave() },
];

/**
 * Overton's (boating and watersports gear; Camping World's), on Salesforce Commerce Cloud. Its
 * register page's create form: first and last name, email, phone (required; it sends no code), ZIP,
 * one password, an email opt-in, unticked, and the Good Sam box; "Create Account" makes the account.
 * The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "overtons-signup",
  name: "Overton's",
  startUrl: "https://www.overtons.com/account-login?action=register",
  allowedDomains: ["overtons.com"],
  platform: "sfcc",
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#registration-form-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
