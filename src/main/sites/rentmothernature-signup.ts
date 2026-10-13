import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Rent Mother Nature (farm gift leases and foods), on WooCommerce: its account page's register form takes a username, the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "rentmothernature-signup",
  name: "Rent Mother Nature",
  startUrl: "https://rentmothernature.com/my-account/",
  allowedDomains: ["rentmothernature.com"],
  category: "retail-food",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
