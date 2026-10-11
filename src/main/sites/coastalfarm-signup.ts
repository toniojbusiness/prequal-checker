import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Coastal Farm & Ranch's own site: its registration form, drawn by script, with a password twice;
 * "Create an Account" makes it.
 */
export default {
  kind: "signup",
  id: "coastalfarm-signup",
  name: "Coastal Farm & Ranch",
  startUrl: "https://www.coastalfarm.com/my-account/registration-page",
  allowedDomains: ["coastalfarm.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
