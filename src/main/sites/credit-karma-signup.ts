import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create form, apart from anything else on the page. */
const FORM = 'form:has(input[type="password"])';

/**
 * Credit Karma's free account (creditkarma.com/signup, "Create your account"): the email and a
 * password of at least 8 characters, ending in "Sign up", which makes the account ("By creating
 * an account, you agree to the Intuit Credit Karma Terms": there is no terms box). "Log in
 * instead" is never clicked.
 *
 * The page's step list names two more steps after it, "Tell us who you are" and "Confirm your
 * identity", where Credit Karma finds the user's credit file (a government ID, so not a simple
 * sign-up). They show only once the account is made, so no test run reaches them: the run ends
 * with the account made, and those two steps are the user's to finish, in the panel or at their
 * first sign-in.
 */
export default {
  kind: "signup",
  id: "credit-karma-signup",
  name: "Credit Karma",
  startUrl: "https://www.creditkarma.com/signup",
  allowedDomains: ["creditkarma.com"],
  category: "finance",
  asks: ["government-id"],
  async fill(ctx) {
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor(`${FORM} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    const made = await fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, maxSteps: 2 });
    if (made === "submitted") ctx.log('Credit Karma made the account; its "Tell us who you are" and "Confirm your identity" steps are yours to finish');
    return made;
  },
} satisfies SignupAdapter;
