import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * AAVSO (the American Association of Variable Star Observers), on its own Auth0 sign-in
 * (auth.aavso.org): the site's "Log in" opens it, its "Sign up" the create form, email and one
 * password; "Continue" makes the free account.
 */
export default {
  kind: "signup",
  id: "aavso-signup",
  name: "AAVSO",
  startUrl: "https://www.aavso.org/",
  allowedDomains: ["aavso.org"],
  category: "education",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^log ?in$/i);
    await ctx.cdp.waitFor('input[name="password"]', 30_000);
    await clickLink(ctx.cdp, /^sign up$/i);
    await ctx.cdp.waitUntil('location.pathname === "/u/signup" && !!document.querySelector(\'input[name="password"]\')', 30_000, "the sign-up form");
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
