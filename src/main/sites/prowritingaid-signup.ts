import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ProWritingAid (writing checker), on its own site: the free plan from the email and a password.
 * "Sign Up" creates it.
 */
export default {
  kind: "signup",
  id: "prowritingaid-signup",
  name: "ProWritingAid",
  startUrl: "https://prowritingaid.com/sign-up",
  allowedDomains: ["prowritingaid.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
