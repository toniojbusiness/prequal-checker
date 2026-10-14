import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Vivelo (custom beach cruiser bikes), on WooCommerce: its account page's register form takes a username, the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "vivelo-signup",
  name: "Vivelo",
  startUrl: "https://vivelo.com/my-account/",
  allowedDomains: ["vivelo.com"],
  category: "retail-sports",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
