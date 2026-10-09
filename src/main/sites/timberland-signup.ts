import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Timberland (VF Corp., Vans' storefront) shows its sign-in form beside "Join community to start
 * earning rewards", the free loyalty program's sign-up: email, password, two required boxes
 * agreeing to the Community Terms of Service and to the terms and privacy policy, and an
 * optional offers box, left as it is. Its reCAPTCHA is the invisible kind, which asks nothing.
 * The sign-in form has no boxes to tick, so the sign-up form is told apart by its own.
 */
export default {
  kind: "signup",
  id: "timberland-signup",
  name: "Timberland",
  startUrl: "https://www.timberland.com/en-us/sign-in",
  allowedDomains: ["timberland.com"],
  async fill(ctx) {
    const form = 'form[data-test-id="base-form"]:has(input[type="checkbox"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
