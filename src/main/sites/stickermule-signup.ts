import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Sticker Mule's own site: name, email and password; "Sign up" makes the account. */
export default {
  kind: "signup",
  id: "stickermule-signup",
  name: "Sticker Mule",
  startUrl: "https://www.stickermule.com/signup",
  allowedDomains: ["stickermule.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input#password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
