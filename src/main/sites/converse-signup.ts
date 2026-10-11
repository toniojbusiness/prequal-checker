import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Converse keeps its own accounts, apart from Nike's. Its sign-up page is one form: email, first
 * and last name, date of birth, an optional phone, the password twice, and email and text
 * sign-up toggles (email on by default), left as they are. "Sign Up" creates the account and
 * agrees to the terms by the click itself ("By creating an account, you agree to the Converse
 * Terms of Use"). The footer's newsletter box has a button of its own, never clicked.
 */
export default {
  kind: "signup",
  id: "converse-signup",
  name: "Converse",
  startUrl: "https://www.converse.com/register",
  allowedDomains: ["converse.com"],
  platform: "sfcc",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="dwfrm_profile_customer_firstname"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: "form#RegistrationForm", maxSteps: 2 });
  },
} satisfies SignupAdapter;
