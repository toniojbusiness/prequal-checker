import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Goldbelly (regional and restaurant foods shipped nationwide), on its own site: email and one password; "Sign Up" makes the account. */
export default {
  kind: "signup",
  id: "goldbelly-signup",
  name: "Goldbelly",
  startUrl: "https://www.goldbelly.com/sign-up",
  allowedDomains: ["goldbelly.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
