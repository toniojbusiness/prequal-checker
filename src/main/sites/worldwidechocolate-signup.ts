import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** World Wide Chocolate, on WooCommerce: its account page's register form takes a username, the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "worldwidechocolate-signup",
  name: "World Wide Chocolate",
  startUrl: "https://worldwidechocolate.com/my-account/",
  allowedDomains: ["worldwidechocolate.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
