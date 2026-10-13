import { withUsernameRule } from "../adapters/kit/username";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Username must be between 5 and 20 characters", letters and digits only. */
const USERNAME_RULE = /^[A-Za-z0-9]{5,20}$/;

/**
 * TeeOff (GolfNow's golf store), on GolfNow's accounts: a username (the profile's, where it fits),
 * first and last name, country, state, ZIP, phone, email, one password and a GolfNow emails box,
 * unticked if the site ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "teeoff-signup",
  name: "TeeOff",
  startUrl: "https://www.teeoff.com/account/create",
  allowedDomains: ["teeoff.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#frmCreateAccount";
    await ctx.cdp.waitFor(`${form} input#Password`, 30_000);
    const run = withUsernameRule(ctx, USERNAME_RULE, "TeeOff takes only usernames of 5 to 20 letters and digits");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
