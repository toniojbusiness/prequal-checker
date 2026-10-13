import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Chairish (vintage furniture and decor), on its own site: "Sign up with email" unfolds the email form where it is folded (email, password, a required terms box, ticked, and an email-list box, left unticked); "Sign Up" creates the buyer account. */
export default {
  kind: "signup",
  id: "chairish-signup",
  name: "Chairish",
  startUrl: "https://www.chairish.com/account/create",
  allowedDomains: ["chairish.com"],
  category: "retail-home",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 10_000);
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
