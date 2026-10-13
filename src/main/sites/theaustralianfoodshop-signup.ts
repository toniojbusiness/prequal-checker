import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Australian Food Shop, on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "theaustralianfoodshop-signup",
  name: "The Australian Food Shop",
  startUrl: "https://theaustralianfoodshop.com/my-account/",
  allowedDomains: ["theaustralianfoodshop.com"],
  category: "retail-food",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
