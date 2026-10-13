import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Nature's Fusions (essential oils and wellness), on WooCommerce: its account page's register form takes the email and a password, with a deals box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "naturesfusions-signup",
  name: "Nature's Fusions",
  startUrl: "https://www.naturesfusions.com/my-account/",
  allowedDomains: ["naturesfusions.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
