import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Martin Greer's Candies, on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "martingreerscandies-signup",
  name: "Martin Greer's Candies",
  startUrl: "https://martingreerscandies.com/my-account/",
  allowedDomains: ["martingreerscandies.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
