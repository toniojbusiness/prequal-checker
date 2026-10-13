import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Garmentory (independent boutiques), on its own site: its sign-up page asks the name, email and password; its interest boxes are left unticked; "Sign Up with Email" creates the account. */
export default {
  kind: "signup",
  id: "garmentory-signup",
  name: "Garmentory",
  startUrl: "https://www.garmentory.com/signup",
  allowedDomains: ["garmentory.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up with email$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
