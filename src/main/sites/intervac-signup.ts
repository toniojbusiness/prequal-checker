import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The password box takes at most 32 characters (its maxlength). */
const PASSWORD_RULE = /^.{1,32}$/;

/**
 * Intervac Home Exchange (the home-exchange network, since 1953), on its own Rails site:
 * /users/sign_up asks first and last name, the email and a password, with the "I accept the
 * Privacy Policy and Terms and Conditions" box, ticked; "Sign up" creates the account. Plans are
 * chosen after it, and the run never picks one nor enters a card.
 */
export default {
  kind: "signup",
  id: "intervac-signup",
  name: "Intervac Home Exchange",
  startUrl: "https://us.intervac-homeexchange.com/users/sign_up",
  allowedDomains: ["intervac-homeexchange.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#user-registration";
    await ctx.cdp.waitFor(`${form} #user_password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Intervac takes only passwords of up to 32 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
