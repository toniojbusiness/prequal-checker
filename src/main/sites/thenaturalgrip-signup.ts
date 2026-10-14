import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Natural Grip (gymnastics and CrossFit hand grips), on WooCommerce: its account page's register form takes the email and the password twice (its anti-spam box is left empty); "Register" creates the account. */
export default {
  kind: "signup",
  id: "thenaturalgrip-signup",
  name: "The Natural Grip",
  startUrl: "https://www.thenaturalgrip.com/my-account/",
  allowedDomains: ["thenaturalgrip.com"],
  category: "retail-sports",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
