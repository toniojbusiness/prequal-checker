import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Gottman Institute (relationship books, courses and tools), on WooCommerce: its account page's register form takes the name, email and a password (its hidden anti-spam box is left alone); "Register" creates the account. */
export default {
  kind: "signup",
  id: "gottman-signup",
  name: "The Gottman Institute",
  startUrl: "https://www.gottman.com/my-account/",
  allowedDomains: ["gottman.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
