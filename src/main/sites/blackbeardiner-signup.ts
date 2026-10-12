import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its agreement box, named "agree", agrees to the Terms & Conditions and Privacy Policy: Register
 * says "Please indicate that you have read and agree to the Terms & Conditions and Privacy Policy"
 * without it.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\bagree\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * Black Bear Diner's own Passport rewards site: name, email, password twice, address, city, state,
 * ZIP and an agreement box; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "blackbeardiner-signup",
  name: "Black Bear Diner",
  startUrl: "https://passport.blackbeardiner.com/register",
  allowedDomains: ["blackbeardiner.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#password_confirmation', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input#password_confirmation)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
