import { withPasswordRule } from "../adapters/kit/password";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its box labelled only "Yes" (", enroll me in the Insider Membership Program", the free loyalty
 * program) is what the account is: "You must agree to create an account", and Create Account stays
 * greyed out until it is ticked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/data-privacy-ack-signup-page/], controls: ["checkbox"], answer: () => check() }];

/**
 * Ocean State Job Lot's own site: its Insider form (name, email, phone, ZIP, password twice);
 * "Create Account" makes it. The page also carries hidden copies of the form and a sign-in form.
 */
export default {
  kind: "signup",
  id: "oceanstatejoblot-signup",
  name: "Ocean State Job Lot",
  startUrl: "https://www.oceanstatejoblot.com/new-insider-signup",
  allowedDomains: ["oceanstatejoblot.com", "mozu.com"],
  async fill(ctx) {
    // Its scripts come from its platform's CDN (Kibo's mozu.com); its form's ids changed in October 2026.
    const form = "form:has(input#passwordSignupPg)";
    await ctx.cdp.waitFor(`${form} input#passwordSignupPg`, 30_000);
    // One page, so there is never a button to advance with.
    // "At least 8 characters and include at least 1 number, 1 upper case letter and 1 lower case
    // letter"; it turned a password with special characters down as "does not comply with the password policy".
    const run = withPasswordRule(ctx, /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9]{8,}$/, "Ocean State Job Lot takes only passwords of 8 or more letters and digits, with a digit, a capital and a small letter");
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
