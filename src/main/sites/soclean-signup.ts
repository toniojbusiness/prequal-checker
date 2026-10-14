import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SoClean (CPAP cleaners and supplies, Peterborough, New Hampshire), on WordPress. Its account page
 * holds the log-in form and, beside it, the register form: email and one password; "Register"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "soclean-signup",
  name: "SoClean",
  startUrl: "https://www.soclean.com/my-account",
  allowedDomains: ["soclean.com"],
  category: "health",
  async fill(ctx) {
    const form = "form#account-registration";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
