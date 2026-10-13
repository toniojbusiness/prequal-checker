import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Challenger Breadware (bread pans), on WooCommerce: its account page's register form takes the email and a password, with a newsletter box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "challengerbreadware-signup",
  name: "Challenger Breadware",
  startUrl: "https://challengerbreadware.com/account/",
  allowedDomains: ["challengerbreadware.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
