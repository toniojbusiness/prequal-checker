import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Rove Concepts (modern furniture), on its own US store: its sign-up page asks the name, email and password twice, with a design-tips box left unticked; "Create Account" creates the account. Its sale banner is closed first. */
export default {
  kind: "signup",
  id: "roveconcepts-signup",
  name: "Rove Concepts",
  startUrl: "https://www.roveconcepts.com/account/signup",
  allowedDomains: ["roveconcepts.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx, 5000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
