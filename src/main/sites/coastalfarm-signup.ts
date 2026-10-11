import { declineCookies } from "../adapters/kit/cookieBanner";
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
    await ctx.cdp.waitFor('input[name="register.password"]', 30_000);
    // Its cookie banner can cover the terms box: "Reject All".
    await declineCookies(ctx.cdp);
    // One page (the footer's newsletter box is outside its form), so there is never a button to advance with.
    const run = withPasswordRule(ctx, /^.{6,12}$/, "Coastal Farm & Ranch takes only passwords of 6 to 12 characters");
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has([name="register.password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
