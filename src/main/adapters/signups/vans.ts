import { fillSteps } from "../stepFiller";
import type { SignupAdapter } from "../types";

/**
 * Vans' "Register or Sign In" page shows its sign-in form beside "Get in the Vans Family", the
 * free loyalty program's sign-up: email, password, two required boxes agreeing to the terms
 * and the privacy policy, and an optional email-offers box, left as it is. The footer's
 * newsletter form asks for a marketing consent of its own, so only the sign-up form is filled.
 */
export const vans: SignupAdapter = {
  kind: "signup",
  id: "vans-signup",
  name: "Vans",
  startUrl: "https://www.vans.com/en-us/sign-in",
  allowedDomains: ["vans.com"],
  async fill(ctx) {
    // The sign-in form has no boxes to tick and the newsletter form a test id of its own.
    const form = 'form[data-test-id="base-form"]:has(input[type="checkbox"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
};
