import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Crowd Cow (small-farm meat and seafood), on its own site: email and one password; "Create
 * Account" makes the free account (no membership needed). The form's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "crowdcow-signup",
  name: "Crowd Cow",
  startUrl: "https://www.crowdcow.com/signup",
  allowedDomains: ["crowdcow.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.signup-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
