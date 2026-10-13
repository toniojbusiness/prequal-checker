import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Economy Candy (New York candy store), on WooCommerce: its account page holds the login form and, beside it, the register form (email and password); "Register" creates the account. */
export default {
  kind: "signup",
  id: "economycandy-signup",
  name: "Economy Candy",
  startUrl: "https://economycandy.com/my-account/",
  allowedDomains: ["economycandy.com"],
  category: "retail-food",
  async fill(ctx) {
    // The register form, the one with an email box (the login form's is a username box).
    const form = 'form:has(input[name="email"]):has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
