import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Universal Cycles' own site: username, password (its confirm box shows once the password is
 * typed), name, email, phone, billing address and a mailing-list box, unticked; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "universalcycles-signup",
  name: "Universal Cycles",
  startUrl: "https://www.universalcycles.com/users/signup.php",
  allowedDomains: ["universalcycles.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#signupForm input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#signupForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
