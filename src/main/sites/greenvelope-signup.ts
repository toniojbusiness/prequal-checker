import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Greenvelope's own site: email, first and last name, password and a box, with an invisible
 * reCAPTCHA (no box); "Start Creating Now" makes the free account.
 */
export default {
  kind: "signup",
  id: "greenvelope-signup",
  name: "Greenvelope",
  startUrl: "https://www.greenvelope.com/sign-up",
  allowedDomains: ["greenvelope.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#gvPasswordHide', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^start creating now$/i, signUp: true, form: 'form#aspnetForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
