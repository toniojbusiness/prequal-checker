import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Firebox Stove (folding camp stoves, made in Utah), on WooCommerce: its account page's register form takes a username, the email and a password, with a newsletter box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "fireboxstove-signup",
  name: "Firebox Stove",
  startUrl: "https://fireboxstove.com/my-account/",
  allowedDomains: ["fireboxstove.com"],
  category: "retail-sports",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
