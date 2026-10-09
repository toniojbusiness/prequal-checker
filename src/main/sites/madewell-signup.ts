import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Madewell's register page ("JOIN NOW") is one form: email, first and last name, a password and
 * an optional mobile number, with optional "Keep me signed in" and SMS marketing boxes, left as
 * they are. "SIGN UP NOW" creates the account, joining Madewell Insider and agreeing to its
 * terms by the click itself; "SIGN UP WITH FACEBOOK" and "SIGN UP WITH APPLE" are never clicked.
 * The footer's newsletter form asks for an email too, so the scan is kept to the account form.
 * The account menu's dialog offers the same sign-up, an email first. J.Crew, in the same group,
 * keeps separate accounts on a different storefront (jcrew-signup).
 */
export default {
  kind: "signup",
  id: "madewell-signup",
  name: "Madewell",
  startUrl: "https://www.madewell.com/register/",
  allowedDomains: ["madewell.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up now$/i, signUp: true, form: 'form:has(input[name="firstName"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
