import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Carbona (stain removers and cleaning products), on WooCommerce: its account page's register form takes a username, the email and a password (its hidden anti-spam box is left alone); "Register" creates the account. */
export default {
  kind: "signup",
  id: "carbona-signup",
  name: "Carbona",
  startUrl: "https://carbona.com/my-account/",
  allowedDomains: ["carbona.com"],
  category: "retail-home",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
