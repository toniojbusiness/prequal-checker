import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "Opt-in to Text Messages", Yes or No, is about "account-related matters and promotions", and the
 * form says it is "not required ... as a condition of purchasing any services": answered No.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "textOptIn", ask: [/\bopt-?in to text messages\b/], controls: ["radio"], answer: () => choice(/^no$/i) }];

/**
 * RentReporters (rent reporting to the credit bureaus): its "Register" page, on Salesforce
 * Experience Cloud, asks first and last name, the email twice and a cell phone, all required, and
 * whether to opt in to its text messages (answered No). "Create Account" makes the free account,
 * agreeing to its terms by the click ("By continuing, you agree to the RentReporters Terms &
 * Conditions and Privacy Policy"); the form has no password box. The run ends there: the paid
 * enrollment that follows (a monthly or annual plan) is the user's to start.
 */
export default {
  kind: "signup",
  id: "rentreporters-signup",
  name: "RentReporters",
  startUrl: "https://account.rentreporters.com/s/Register",
  allowedDomains: ["rentreporters.com"],
  category: "finance",
  async fill(ctx) {
    // Its boxes are Lightning web components', inside shadow roots: waited for by the phone box.
    await ctx.cdp.waitFor('input[type="tel"]', 45_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
