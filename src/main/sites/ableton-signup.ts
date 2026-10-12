import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ableton's own site: its create form beside the sign-in form (email, password, optional names,
 * country and a newsletter box, unticked); "Create account" makes it.
 */
export default {
  kind: "signup",
  id: "ableton-signup",
  name: "Ableton",
  startUrl: "https://www.ableton.com/en/login/?next=/",
  allowedDomains: ["ableton.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#registration-form input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#registration-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
