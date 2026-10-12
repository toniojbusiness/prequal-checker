import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lumosity (brain training), on its own site: "Sign up to train your brain for free" with the email
 * and a password. "Continue" creates the free account.
 */
export default {
  kind: "signup",
  id: "lumosity-signup",
  name: "Lumosity",
  startUrl: "https://app.lumosity.com/signup",
  allowedDomains: ["lumosity.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
