import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cutco, on its own storefront. Its sign-in page holds the sign-in form and, beside it, the
 * create-account form: email, a special-offers box (unticked if the site ticks it), the password
 * twice, first and last name, street address, ZIP and phone. "Create Account" creates the
 * account. The cookie banner's "Reject All" is clicked first.
 */
export default {
  kind: "signup",
  id: "cutco-signup",
  name: "Cutco",
  startUrl: "https://www.cutco.com/account/sign-in",
  allowedDomains: ["cutco.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
