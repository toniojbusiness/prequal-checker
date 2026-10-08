import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * Crocs' login page shows its "Log In" and "Sign Up For Free" forms side by side. The sign-up
 * form asks for first and last name, the email and password twice each, and offers a Crocs
 * Club marketing box, left as it is; "Sign Up" agrees to the terms by the click itself.
 */
export default {
  kind: "signup",
  id: "crocs-signup",
  name: "Crocs",
  startUrl: "https://www.crocs.com/login",
  allowedDomains: ["crocs.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has([name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
