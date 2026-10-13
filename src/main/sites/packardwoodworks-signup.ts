import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Miva's answer when it turns the account down (its reCAPTCHA check among the reasons), shown over
 * the form it sends back: the account wasn't made, so the run goes to the user.
 */
const REFUSED = { text: /\bthe requested action cannot be performed at this time\b/i, what: "another try later (it turned the account down)" };

/**
 * Packard Woodworks (woodturning tools and supplies), on Miva. Its customer log-in page holds the
 * sign-in forms and, below them, the create form: first and last name, email and one password;
 * "Create My Account" makes the account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "packardwoodworks-signup",
  name: "Packard Woodworks",
  startUrl: "https://www.packardwoodworks.com/LOGN.html",
  allowedDomains: ["packardwoodworks.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form:has(#register_password)";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, blockers: [REFUSED], maxSteps: 2 });
  },
} satisfies SignupAdapter;
