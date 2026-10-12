import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Animoto (video maker), on its own site: the free Basic plan from the email and a password, under
 * an invisible reCAPTCHA badge (no box). "Create account" creates it.
 */
export default {
  kind: "signup",
  id: "animoto-signup",
  name: "Animoto",
  startUrl: "https://animoto.com/sign-up",
  allowedDomains: ["animoto.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
