import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Aaptiv (audio and video workouts; the account is free, plans are paid), on its own site:
 * "Create your account" asks the email and a password of 6 or more characters; "Continue" creates
 * the account, agreeing to the terms by the click itself, and a plan picker follows, which the run
 * never answers (its Checkout is never clicked). The page's hidden log-in form is never filled.
 */
export default {
  kind: "signup",
  id: "aaptiv-signup",
  name: "Aaptiv",
  startUrl: "https://my.aaptiv.com/get-started",
  allowedDomains: ["aaptiv.com"],
  category: "fitness",
  async fill(ctx) {
    const form = "form#aap-signup-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
