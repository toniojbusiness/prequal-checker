import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Castlery (furniture), on its own US store: its sign-up page asks the email and the password twice, with a terms box (ticked) and a marketing box (left unticked); "Sign Up" creates the account. Its gift teaser is closed first. */
export default {
  kind: "signup",
  id: "castlery-signup",
  name: "Castlery",
  startUrl: "https://www.castlery.com/us/signup",
  allowedDomains: ["castlery.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await closeOfferPopup(ctx, 5000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
