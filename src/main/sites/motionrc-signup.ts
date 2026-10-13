import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Motion RC (radio-control aircraft), on its own store: first and last name, email, one password
 * and "I agree to the terms and conditions.", ticked; "Create Account" makes the account. Its
 * cookie bar is declined.
 */
export default {
  kind: "signup",
  id: "motionrc-signup",
  name: "Motion RC",
  startUrl: "https://motionrc.com/sign-up",
  allowedDomains: ["motionrc.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[name="firstName"])';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    await declineCookies(ctx.cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
