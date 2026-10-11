import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Weather Channel's own site (weather.com): first name, email, password twice and email-list
 * boxes, unticked; "Sign up for free" makes it.
 */
export default {
  kind: "signup",
  id: "weather-signup",
  name: "The Weather Channel",
  startUrl: "https://weather.com/signup",
  allowedDomains: ["weather.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up for free$/i, signUp: true, form: 'form:has(input[name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
