import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Coastal Farm & Ranch's own site: its registration form, drawn by script, with a password of 6 to
 * 12 characters ("Your password has to be between 6 and 12 characters long") twice; "Create an
 * Account" makes it.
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
    const run = withPasswordRule(ctx, /^.{6,12}$/, "Coastal Farm & Ranch takes only passwords of 6 to 12 characters");
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
