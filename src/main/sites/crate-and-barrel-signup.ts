import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickButtonIfShown } from "../adapters/kit/popups";

/**
 * Crate & Barrel (with Crate & Kids) has a create-account page of its own: first and last name,
 * phone, email and a password on one page, ending in "Create Account", whose click agrees to the
 * terms ("By creating an account you are agreeing to our Terms of Use"). The two "Sign up for
 * ... texts" boxes are marketing and left as they are. A newsletter pop-up ("Save 10% off
 * full-price items") can open over the page; its "Maybe Later" closes it without signing up.
 */
export default {
  kind: "signup",
  id: "crate-and-barrel-signup",
  name: "Crate & Barrel",
  startUrl: "https://www.crateandbarrel.com/account/create-account",
  allowedDomains: ["crateandbarrel.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // The pop-up, if it opens, holds the page until answered.
    await clickButtonIfShown(ctx.cdp, /^maybe later$/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
