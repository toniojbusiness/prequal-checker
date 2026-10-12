import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Headspace (meditation), on its own site: a free account (the subscription is offered after, never
 * required). The email and a terms box (ticked) come first ("Continue", with a marketing box
 * unticked), then the password.
 */
export default {
  kind: "signup",
  id: "headspace-signup",
  name: "Headspace",
  startUrl: "https://www.headspace.com/register",
  allowedDomains: ["headspace.com"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|create my account)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
