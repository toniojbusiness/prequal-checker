import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Slickdeals, on its own site: "Join Slickdeals" takes the email and the terms box (ticked) first
 * (Continue), then a code it emails, which Gmail types, and the username and password step. A free
 * account.
 */
export default {
  kind: "signup",
  id: "slickdeals-signup",
  name: "Slickdeals",
  startUrl: "https://slickdeals.net/register/",
  allowedDomains: ["slickdeals.net"],
  category: "retail-general",
  emailed: { from: ["slickdeals.net"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|join|finish)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
