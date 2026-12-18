import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create form: the one holding its terms box. */
const FORM = 'form:has(input[name="terms_and_conditions"])';

/**
 * B&J Burgers (burger restaurant, San Francisco, CA), on the site Chowly now serves it (it was on
 * Koala's, Chowly's older ordering pages, until December 2026). Its /sign-up page, "Create an
 * Account", is one form: first and last name, the email, a phone and a password, with a required
 * terms box ("I accept the terms & conditions and privacy policy for ordering from B and J
 * Burgers."), ticked by its own box; "Create Account" makes the free ordering account. A cookie
 * banner is declined.
 */
export default {
  kind: "signup",
  id: "bandjburgers-signup",
  name: "B&J Burgers",
  startUrl: "https://www.bandjburgers.com/sign-up",
  allowedDomains: ["bandjburgers.com"],
  category: "dining",
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input#password`, 30_000);
    await declineCookies(ctx.cdp, { timeoutMs: 3000 });
    // Its label is mostly links to the terms and the policy, so a click on it can open one
    // instead: its own box is ticked here.
    await ctx.cdp.evaluate(`(() => { const box = document.querySelector('${FORM} input[name="terms_and_conditions"]'); if (box && !box.checked) box.click(); })()`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
