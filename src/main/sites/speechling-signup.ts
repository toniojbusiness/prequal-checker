import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Speechling (language pronunciation coaching), on its own site. Its sign-up page is one form:
 * email and password; "Sign Up" makes the free-plan account.
 */
export default {
  kind: "signup",
  id: "speechling-signup",
  name: "Speechling",
  startUrl: "https://speechling.com/signup",
  allowedDomains: ["speechling.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign ?up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
